import { createHash } from 'node:crypto';
export function demoSlot(id){return /^PILOT-D(0[123])[A-F0-9]{20}$/.exec(id||'')?.[1]||null}
export function demoLearnerId(user,pkg,sha,slot){return 'PILOT-D'+slot+createHash('sha256').update([user,pkg,sha,slot].join(':')).digest('hex').slice(0,20).toUpperCase()}
export const isDemoAttempt=a=>!!demoSlot(a?.synthetic_learner_id);
