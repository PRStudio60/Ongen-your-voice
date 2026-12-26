import type { Recording } from "./useRecording";

export function RecordButton({ state, start, finish }: Recording) {
  const isRecording = state === "recording";
  return (
    <button
      type="button"
      className={`record ${isRecording ? "is-recording" : ""}`}
      onClick={isRecording ? finish : start}
      disabled={state === "starting" || state === "finishing"}
    >
      <span className="record-mark" aria-hidden="true" />
      {isRecording ? "録音を終える" : state === "finishing" ? "読み込み中" : "録音する"}
    </button>
  );
}
