"use client";

import { FormEvent, useState } from "react";

import { supabase } from "@/lib/supabase";
import { translate } from "@/lib/translations";
import type { PreferredLanguage } from "@/lib/translations";

type AuthMode = "sign_in" | "sign_up";

type AuthModalProps = {
  language: PreferredLanguage;
  onClose: () => void;
};

export default function AuthModal({ language, onClose }: AuthModalProps) {
  const [mode, setMode] = useState<AuthMode>("sign_in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");
    if (!supabase) {
      setErrorMessage(
        t("authNotConfigured"),
      );
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === "sign_in") {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        onClose();
        return;
      }

      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      if (data.session) {
        onClose();
      } else {
        setSuccessMessage(
          t("accountCreated"),
        );
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : t("authFailed"),
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function changeMode(nextMode: AuthMode) {
    setMode(nextMode);
    setErrorMessage("");
    setSuccessMessage("");
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#062417]/65 p-4 backdrop-blur-sm"
      dir={language === "ur" ? "rtl" : "ltr"}
      lang={language === "ur" ? "ur" : language === "roman_urdu" ? "ur-Latn" : "en"}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        aria-labelledby="auth-modal-title"
        aria-modal="true"
        className="w-full max-w-md rounded-3xl border border-[#dce8df] bg-white p-6 shadow-2xl sm:p-8"
        role="dialog"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.15em] text-[#0b6e3f]">
              HaqSathi AI
            </p>
            <h2 className="mt-1 text-2xl font-bold text-[#173525]" id="auth-modal-title">
              {mode === "sign_in" ? t("welcomeBack") : t("createAccount")}
            </h2>
            <p className="mt-2 text-sm leading-6 text-[#738579]">
              {t("authDescription")}
            </p>
          </div>
          <button
            aria-label={t("closeDialog")}
            className="flex size-9 shrink-0 items-center justify-center rounded-full text-xl text-[#668171] transition hover:bg-[#f1f7f3]"
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>

        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
          <label className="block">
            <span className="mb-2 block text-sm font-semibold text-[#214331]">
              {t("email")}
            </span>
            <input
              autoComplete="email"
              className="form-input"
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
          <label className="block">
            <span className="mb-2 block text-sm font-semibold text-[#214331]">
              {t("password")}
            </span>
            <input
              autoComplete={mode === "sign_in" ? "current-password" : "new-password"}
              className="form-input"
              minLength={6}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>

          {errorMessage ? (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              {errorMessage}
            </p>
          ) : null}
          {successMessage ? (
            <p className="rounded-xl bg-[#edf6ef] px-3 py-2 text-sm text-[#285c3b]" role="status">
              {successMessage}
            </p>
          ) : null}

          <button
            className="flex min-h-12 w-full items-center justify-center rounded-xl bg-[#0b6e3f] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#085a33] disabled:cursor-wait disabled:opacity-60"
            disabled={isSubmitting}
            type="submit"
          >
            {isSubmitting
              ? t("pleaseWait")
              : mode === "sign_in"
                ? t("signIn")
                : t("createAccountAction")}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-[#738579]">
          {mode === "sign_in" ? t("newToHaqSathi") : t("alreadyAccount")}{" "}
          <button
            className="font-bold text-[#0b6e3f] underline-offset-2 hover:underline"
            onClick={() =>
              changeMode(mode === "sign_in" ? "sign_up" : "sign_in")
            }
            type="button"
          >
            {mode === "sign_in" ? t("createAccountAction") : t("signInAction")}
          </button>
        </p>
      </section>
    </div>
  );
}
