/**
 * src/lib/jobs.ts
 * ---------------
 * Job / tracking data model for the Master Zhang & NEXUS GPS tracking system.
 * All data lives in Cloudflare KV (JOBS binding).
 *
 * Key schema:
 *   job:{trackToken}       → JobRecord (main record)
 *   driver:{driverToken}   → trackToken
 *   jobid:{jobId}          → trackToken
 *   jobs:index             → string[] of trackTokens (for admin listing)
 */

export type JobStatus =
  | 'pending'      // Quote received, no driver assigned yet
  | 'assigned'     // Driver assigned, not yet started
  | 'en_route'     // Driver on the way to customer
  | 'arrived'      // Driver arrived at location
  | 'in_progress'  // Job underway
  | 'complete';    // Job done

export interface JobRecord {
  trackToken: string;    // Customer-facing read token (UUID)
  driverToken: string;   // Driver-facing write token (UUID, rotated per job)
  jobId: string;         // Original quote/booking reference (e.g., NZ-1234)
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  serviceType: string;   // 'moving' | 'cleanup' | 'snow' | 'yard' | 'move' | etc.
  serviceAddress: string; // Postal code / address for the job pin
  scheduledAt: string;   // ISO datetime or human string ('' = TBD)
  notes: string;
  // Assigned driver info (set by dispatcher)
  driverName: string;
  vehicleLabel: string;
  assignedTeamId?: string; // '001' | '002' | '003' | ''
  // Live location (updated by driver app)
  status: JobStatus;
  stageOverride?: number; // Explicit 0..6 stage index set by admin/dispatcher
  lat: number | null;
  lng: number | null;
  lastUpdated: string;   // ISO timestamp of last GPS ping or status change
  createdAt: string;
  // Optional agreement & estimate metadata
  termsAccepted?: boolean;
  signedAt?: string;
  estimate?: number;
  services?: string[];
  adminNotes?: string;
}

/* ------------------------------------------------------------------ */
/* Crypto helpers                                                       */
/* ------------------------------------------------------------------ */

/** Generate a URL-safe UUID v4 token. */
export function generateToken(): string {
  return crypto.randomUUID();
}

/* ------------------------------------------------------------------ */
/* KV helpers                                                           */
/* ------------------------------------------------------------------ */

export type KVNamespace = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
};

export const JOB_TTL_SECONDS = 60 * 60 * 24 * 60; // 60 days
export const INDEX_KEY = 'jobs:index';

export async function createJob(
  kv: KVNamespace,
  data: Omit<JobRecord, 'trackToken' | 'driverToken' | 'createdAt' | 'lastUpdated' | 'status' | 'lat' | 'lng'> & {
    trackToken?: string;
  }
): Promise<JobRecord> {
  const now = new Date().toISOString();
  const job: JobRecord = {
    ...data,
    trackToken: data.trackToken?.trim() || generateToken(),
    driverToken: generateToken(),
    status: 'pending',
    stageOverride: data.termsAccepted ? 1 : 0,
    lat: null,
    lng: null,
    lastUpdated: now,
    createdAt: now,
    termsAccepted: Boolean(data.termsAccepted),
  };

  // Store the job by trackToken
  await kv.put(`job:${job.trackToken}`, JSON.stringify(job), { expirationTtl: JOB_TTL_SECONDS });
  // Store reverse lookup: driverToken → trackToken
  await kv.put(`driver:${job.driverToken}`, job.trackToken, { expirationTtl: JOB_TTL_SECONDS });
  // Store reverse lookup: jobId (e.g. NZ-1234) → trackToken
  if (job.jobId) {
    await kv.put(`jobid:${job.jobId.trim().toUpperCase()}`, job.trackToken, { expirationTtl: JOB_TTL_SECONDS });
  }

  // Update the index (best-effort — read-modify-write)
  const indexRaw = await kv.get(INDEX_KEY);
  const index: string[] = indexRaw ? JSON.parse(indexRaw) : [];
  index.unshift(job.trackToken); // newest first
  // Keep max 300 entries in index
  await kv.put(INDEX_KEY, JSON.stringify(index.slice(0, 300)));

  return job;
}

export async function getJobByTrackToken(kv: KVNamespace, tokenOrId: string): Promise<JobRecord | null> {
  const clean = (tokenOrId || '').trim();
  if (!clean) return null;

  // 1. Direct lookup by trackToken
  const raw = await kv.get(`job:${clean}`);
  if (raw) {
    return JSON.parse(raw) as JobRecord;
  }

  // 2. Reverse lookup by booking reference ID (e.g., NZ-1234)
  const upperId = clean.toUpperCase();
  const mappedToken = await kv.get(`jobid:${upperId}`);
  if (mappedToken) {
    const mappedRaw = await kv.get(`job:${mappedToken}`);
    if (mappedRaw) {
      return JSON.parse(mappedRaw) as JobRecord;
    }
  }

  // 3. Fallback scan of jobs:index for older records created before jobid: index
  const indexRaw = await kv.get(INDEX_KEY);
  if (indexRaw) {
    try {
      const tokens: string[] = JSON.parse(indexRaw);
      for (const t of tokens) {
        const itemRaw = await kv.get(`job:${t}`);
        if (!itemRaw) continue;
        const parsed = JSON.parse(itemRaw) as JobRecord;
        if (parsed.jobId && parsed.jobId.trim().toUpperCase() === upperId) {
          await kv.put(`jobid:${upperId}`, parsed.trackToken, { expirationTtl: JOB_TTL_SECONDS });
          return parsed;
        }
      }
    } catch {
      // ignore index parse errors
    }
  }

  return null;
}

export async function getJobByDriverToken(kv: KVNamespace, driverToken: string): Promise<JobRecord | null> {
  const trackTokenRaw = await kv.get(`driver:${driverToken}`);
  if (!trackTokenRaw) return null;
  return getJobByTrackToken(kv, trackTokenRaw);
}

export async function acceptJobTerms(
  kv: KVNamespace,
  job: JobRecord,
): Promise<JobRecord> {
  const now = new Date().toISOString();
  const currentStage = getTrackingStageIndex(job);
  const updated: JobRecord = {
    ...job,
    termsAccepted: true,
    signedAt: now,
    stageOverride: Math.max(currentStage, 1),
    lastUpdated: now,
  };
  await kv.put(`job:${job.trackToken}`, JSON.stringify(updated), { expirationTtl: JOB_TTL_SECONDS });
  return updated;
}

export async function updateJobLocation(
  kv: KVNamespace,
  job: JobRecord,
  lat: number,
  lng: number,
  status: JobStatus,
): Promise<JobRecord> {
  let stageOverride = job.stageOverride;
  if (status === 'complete') stageOverride = 6;
  else if (status === 'in_progress') stageOverride = 5;
  else if (status === 'en_route' || status === 'arrived') stageOverride = 4;
  else if (status === 'assigned') stageOverride = job.scheduledAt ? 3 : 2;

  const updated: JobRecord = {
    ...job,
    lat,
    lng,
    status,
    stageOverride,
    lastUpdated: new Date().toISOString(),
  };
  await kv.put(`job:${job.trackToken}`, JSON.stringify(updated), { expirationTtl: JOB_TTL_SECONDS });
  return updated;
}

export async function assignDriver(
  kv: KVNamespace,
  job: JobRecord,
  driverName: string,
  vehicleLabel: string,
  assignedTeamId?: string,
): Promise<JobRecord> {
  const newDriverToken = job.driverToken || generateToken();
  const currentStage = getTrackingStageIndex(job);
  const nextStage = Math.max(currentStage, job.scheduledAt ? 3 : 2);
  const updated: JobRecord = {
    ...job,
    driverName,
    vehicleLabel,
    assignedTeamId: assignedTeamId ?? job.assignedTeamId,
    driverToken: newDriverToken,
    status: job.status === 'pending' ? 'assigned' : job.status,
    stageOverride: nextStage,
    lastUpdated: new Date().toISOString(),
  };
  // Store updated job
  await kv.put(`job:${job.trackToken}`, JSON.stringify(updated), { expirationTtl: JOB_TTL_SECONDS });
  // Store reverse lookup: driverToken → trackToken
  await kv.put(`driver:${newDriverToken}`, job.trackToken, { expirationTtl: JOB_TTL_SECONDS });
  return updated;
}

export interface AdminJobUpdateInput {
  stageIndex?: number;
  status?: JobStatus;
  termsAccepted?: boolean;
  scheduledAt?: string;
  estimate?: number | null;
  driverName?: string;
  vehicleLabel?: string;
  assignedTeamId?: string;
  notes?: string;
  adminNotes?: string;
  serviceAddress?: string;
  customerName?: string;
  customerPhone?: string;
}

export async function updateJobAdmin(
  kv: KVNamespace,
  job: JobRecord,
  updates: AdminJobUpdateInput
): Promise<JobRecord> {
  const now = new Date().toISOString();
  let status = updates.status ?? job.status;
  let termsAccepted = updates.termsAccepted !== undefined ? updates.termsAccepted : Boolean(job.termsAccepted);
  let signedAt = job.signedAt;
  let stageOverride = job.stageOverride;

  if (typeof updates.stageIndex === 'number' && updates.stageIndex >= 0 && updates.stageIndex <= 6) {
    stageOverride = updates.stageIndex;
    if (updates.stageIndex === 0) {
      status = 'pending';
    } else if (updates.stageIndex === 1) {
      status = 'pending';
      termsAccepted = true;
      if (!signedAt) signedAt = now;
    } else if (updates.stageIndex === 2) {
      status = 'assigned';
      termsAccepted = true;
      if (!signedAt) signedAt = now;
    } else if (updates.stageIndex === 3) {
      status = 'assigned';
      termsAccepted = true;
      if (!signedAt) signedAt = now;
    } else if (updates.stageIndex === 4) {
      status = 'en_route';
      termsAccepted = true;
    } else if (updates.stageIndex === 5) {
      status = 'in_progress';
      termsAccepted = true;
    } else if (updates.stageIndex === 6) {
      status = 'complete';
      termsAccepted = true;
    }
  } else if (updates.status) {
    if (updates.status === 'complete') stageOverride = 6;
    else if (updates.status === 'in_progress') stageOverride = 5;
    else if (updates.status === 'en_route' || updates.status === 'arrived') stageOverride = 4;
    else if (updates.status === 'assigned') stageOverride = (updates.scheduledAt ?? job.scheduledAt) ? 3 : 2;
    else if (updates.status === 'pending') stageOverride = termsAccepted ? 1 : 0;
  }

  const updated: JobRecord = {
    ...job,
    status,
    stageOverride,
    termsAccepted,
    signedAt,
    scheduledAt: updates.scheduledAt !== undefined ? updates.scheduledAt : job.scheduledAt,
    estimate: updates.estimate !== undefined ? (updates.estimate === null ? undefined : updates.estimate) : job.estimate,
    driverName: updates.driverName !== undefined ? updates.driverName : job.driverName,
    vehicleLabel: updates.vehicleLabel !== undefined ? updates.vehicleLabel : job.vehicleLabel,
    assignedTeamId: updates.assignedTeamId !== undefined ? updates.assignedTeamId : job.assignedTeamId,
    notes: updates.notes !== undefined ? updates.notes : job.notes,
    adminNotes: updates.adminNotes !== undefined ? updates.adminNotes : job.adminNotes,
    serviceAddress: updates.serviceAddress !== undefined ? updates.serviceAddress : job.serviceAddress,
    customerName: updates.customerName !== undefined ? updates.customerName : job.customerName,
    customerPhone: updates.customerPhone !== undefined ? updates.customerPhone : job.customerPhone,
    lastUpdated: now,
  };

  await kv.put(`job:${job.trackToken}`, JSON.stringify(updated), { expirationTtl: JOB_TTL_SECONDS });
  if (updated.driverToken) {
    await kv.put(`driver:${updated.driverToken}`, updated.trackToken, { expirationTtl: JOB_TTL_SECONDS });
  }
  return updated;
}

export async function deleteJob(kv: KVNamespace, tokenOrId: string): Promise<boolean> {
  const job = await getJobByTrackToken(kv, tokenOrId);
  if (!job) return false;

  await kv.delete(`job:${job.trackToken}`);
  if (job.driverToken) {
    await kv.delete(`driver:${job.driverToken}`);
  }
  if (job.jobId) {
    await kv.delete(`jobid:${job.jobId.trim().toUpperCase()}`);
  }

  const indexRaw = await kv.get(INDEX_KEY);
  if (indexRaw) {
    try {
      const tokens: string[] = JSON.parse(indexRaw);
      const next = tokens.filter((t) => t !== job.trackToken);
      await kv.put(INDEX_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return true;
}

export async function listJobs(kv: KVNamespace): Promise<JobRecord[]> {
  const indexRaw = await kv.get(INDEX_KEY);
  if (!indexRaw) return [];
  const tokens: string[] = JSON.parse(indexRaw);
  const jobs = await Promise.all(tokens.map((t) => getJobByTrackToken(kv, t)));
  return jobs.filter((j): j is JobRecord => j !== null);
}

/** Map a JobRecord to its 0..6 index in the 7-step tracking pipeline. */
export function getTrackingStageIndex(job: JobRecord): number {
  if (typeof job.stageOverride === 'number' && job.stageOverride >= 0 && job.stageOverride <= 6) {
    return job.stageOverride;
  }
  if (job.status === 'complete') return 6;
  if (job.status === 'in_progress') return 5;
  if (job.status === 'en_route' || job.status === 'arrived') return 4;
  if (job.status === 'assigned') {
    return job.scheduledAt ? 3 : 2;
  }
  return job.termsAccepted ? 1 : 0;
}

/** 7-step tracking stage labels (0..6) */
export const STAGE_DEFINITIONS = [
  { index: 0, code: '01', zh: '已提交',     en: 'Requested',      badgeClass: 'bg-slate-500/15 text-slate-300 border-slate-500/30' },
  { index: 1, code: '02', zh: '规则已同意', en: 'Rules Accepted', badgeClass: 'bg-teal-500/15 text-teal-300 border-teal-500/30' },
  { index: 2, code: '03', zh: '已确认',     en: 'Confirmed',      badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  { index: 3, code: '04', zh: '已排期',     en: 'Scheduled',      badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  { index: 4, code: '05', zh: '团队出发',   en: 'Team En Route',  badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  { index: 5, code: '06', zh: '服务进行中', en: 'In Progress',    badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
  { index: 6, code: '07', zh: '已完成',     en: 'Completed',      badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
];

/** Human-readable status labels for both locales. */
export const STATUS_LABELS: Record<JobStatus, { en: string; zh: string; color: string }> = {
  pending:     { en: 'Awaiting dispatch',  zh: '等待调度',     color: 'text-ink-400' },
  assigned:    { en: 'Driver assigned',    zh: '已分配车队',   color: 'text-blue-400' },
  en_route:    { en: 'Driver en route',    zh: '团队正在前往', color: 'text-amber-400' },
  arrived:     { en: 'Driver arrived',     zh: '团队已到达',   color: 'text-copper-400' },
  in_progress: { en: 'Job in progress',    zh: '正在服务中',   color: 'text-green-400' },
  complete:    { en: 'Job complete ✓',     zh: '服务已完成 ✓', color: 'text-green-300' },
};

/** Default known teams/drivers — also customizable via Employee Management in KV. */
export const DRIVERS = [
  { id: '001', name: '张师傅团队 · 001 (Master Zhang)', vehicle: '厢式货车 — GTA 西区 (Box Truck)' },
  { id: '002', name: '李师傅团队 · 002 (Master Li)',   vehicle: '皮卡加拖车 — GTA 东区 (Pickup & Trailer)' },
  { id: '003', name: '王师傅团队 · 003 (Master Wang)', vehicle: '货运面包车 — GTA 中区 (Cargo Van)' },
];
