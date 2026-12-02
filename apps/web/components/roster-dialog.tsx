import { useEffect, useRef, useState } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { TextButton } from "@openameba/spindle-ui/TextButton";
import { TextField } from "@openameba/spindle-ui/Form/TextField";
import { api, APIError, REQUEST_BUDGET } from "../lib/api";
import type { Preferences } from "../lib/types";
import { Message } from "./guidance-feedback";
import { useOffline } from "./offline-context";

export default function RosterDialog({
  number,
  onClose,
  onSaved,
  onExpired,
}: {
  number: number | null;
  onClose: () => void;
  onSaved: (profile: Preferences) => void;
  onExpired: () => void;
}) {
  const { offline } = useOffline();
  const mounted = useRef(false);
  const request = useRef<AbortController | null>(null);
  const ref = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(number === null ? "" : String(number)),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    mounted.current = true;
    ref.current?.showModal();
    input.current?.focus();
    return () => {
      mounted.current = false;
      request.current?.abort();
      ref.current?.close();
    };
  }, []);
  async function save() {
    if (offline || pending || !mounted.current) return;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 99) {
      setError("名簿番号を確認してください。");
      return;
    }
    setPending(true);
    setError("");
    const controller = new AbortController();
    request.current = controller;
    const timer = setTimeout(() => controller.abort(), REQUEST_BUDGET);
    try {
      const profile = await api<Preferences>("/api/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roster_number: parsed }),
        signal: controller.signal,
      });
      if (mounted.current && !controller.signal.aborted) onSaved(profile);
    } catch (cause) {
      if (!mounted.current) return;
      if (cause instanceof APIError && cause.status === 401) onExpired();
      else
        setError(
          cause instanceof Error
            ? cause.message
            : "保存できませんでした。もう一度お試しください。",
        );
    } finally {
      clearTimeout(timer);
      if (mounted.current) setPending(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className="roster-dialog"
      aria-labelledby="roster-title"
      onCancel={(event) => {
        if (pending) event.preventDefault();
        else onClose();
      }}
    >
      <form
        className="dialog-inner"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2 id="roster-title">名簿番号の設定</h2>
        <p className="roster-class">Ec4</p>
        <label htmlFor="roster-number">名簿番号</label>
        <TextField
          ref={input}
          id="roster-number"
          type="number"
          inputMode="numeric"
          min="1"
          max="99"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          required
          disabled={pending}
          hasError={Boolean(error)}
          aria-describedby={error ? "roster-error" : undefined}
        />
        {error && (
          <div id="roster-error">
            <Message error>{error}</Message>
          </div>
        )}
        <div className="dialog-actions">
          <TextButton type="button" onClick={onClose} disabled={pending}>
            {number === null ? "あとで" : "キャンセル"}
          </TextButton>
          <Button type="submit" disabled={pending}>
            {pending ? "保存中" : "保存する"}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
