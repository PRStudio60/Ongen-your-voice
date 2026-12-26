/**
 * 使える量の上限。課金枠を足すときは PLANS に行を増やし、
 * currentPlan() が購入状態に合わせたプランを返すようにする。
 */
export interface Plan {
  id: string;
  maxVoices: number;
  wavDownloadsPerDay: number;
}

const PLANS = {
  free: { id: "free", maxVoices: 3, wavDownloadsPerDay: 10 },
} as const satisfies Record<string, Plan>;

export function currentPlan(): Plan {
  return PLANS.free;
}

export const MAX_RECORDING_SECONDS = 30;
export const MAX_TEXT_LENGTH = 100;
export const MAX_VOICE_NAME_LENGTH = 16;
