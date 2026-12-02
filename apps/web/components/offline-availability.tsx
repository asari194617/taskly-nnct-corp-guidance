import type { OfflinePreparation } from "./use-offline-map-preparation";

const messages = {
  offline: "オフライン・保存済みの情報を表示中",
  ready: "オフライン用データを保存済み",
  unavailable: "この端末にはオフライン用データを保存できません",
  partial: "一部の地図はまだ保存されていません",
  preparing: "オフライン用データを保存しています",
};

export default function OfflineAvailability({
  offline,
  preparation,
  shellReady,
  savedAt,
}: {
  offline: boolean;
  preparation: OfflinePreparation;
  shellReady: boolean;
  savedAt: number | null;
}) {
  const state = offline
    ? "offline"
    : preparation === "ready" && !shellReady
      ? "preparing"
      : preparation;
  return (
    <div
      role="status"
      aria-label="オフライン用データ"
      className={offline ? "offline-availability" : "sr-only"}
      data-state={state}
      data-offline={offline ? "true" : "false"}
    >
      {messages[state]}
      {savedAt && (
        <span className="sr-only">
          {" "}
          保存日時 {new Date(savedAt).toLocaleString("ja-JP")}
        </span>
      )}
    </div>
  );
}
