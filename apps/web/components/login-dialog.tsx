"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { Dialog } from "@openameba/spindle-ui/Dialog";

export default function LoginDialog({
  onClose,
  onLogin,
  disabled,
}: {
  onClose: () => void;
  onLogin: () => void;
  disabled: boolean;
}) {
  const returnFocus = useRef<HTMLElement | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const previous = document.activeElement;
    returnFocus.current = previous instanceof HTMLElement ? previous : null;
  }, []);
  useEffect(() => {
    closeButton.current?.focus();
    return () => returnFocus.current?.focus({ preventScroll: true });
  }, []);
  return (
    <Dialog.Frame
      open
      className="guest-login-dialog"
      aria-labelledby="guest-login-title"
      aria-describedby="guest-login-description"
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
        if (event.key !== "Tab") return;
        const controls =
          event.currentTarget.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          );
        const first = controls[0],
          last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
    >
      <Dialog.Title id="guest-login-title">
        ログインしてすべての機能を使う
      </Dialog.Title>
      <Dialog.Body id="guest-login-description">
        すべての企業の検索、指定企業・予定・会場マップの確認、気になる企業の保存ができます。
      </Dialog.Body>
      <Dialog.ButtonGroup direction="column">
        <Button
          type="button"
          layout="fullWidth"
          disabled={disabled}
          onClick={onLogin}
        >
          学校のメールアドレスでログイン
        </Button>
        <Button
          ref={closeButton}
          type="button"
          layout="fullWidth"
          variant="neutral"
          onClick={onClose}
        >
          閉じる
        </Button>
      </Dialog.ButtonGroup>
    </Dialog.Frame>
  );
}
