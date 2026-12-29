import { useState } from "react";
import { AlertCircle, Check, Eye, EyeOff, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { passwordChecks } from "@/lib/password";

export const PASSWORD_INPUT_CLASS =
  "w-full rounded-xl border border-border bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20";

const CHECKLIST_ITEMS = [
  ["length", "At least 8 characters"],
  ["lower", "One lowercase letter"],
  ["upper", "One uppercase letter"],
  ["number", "One number"],
  ["symbol", "One symbol"],
];

export function PasswordChecklist({ password, id, className }) {
  const checks = passwordChecks(password);
  return (
    <ul
      id={id}
      aria-label="Password requirements"
      className={cn("mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5", className)}
    >
      {CHECKLIST_ITEMS.map(([key, text]) => {
        const met = checks[key];
        return (
          <li
            key={key}
            className={cn(
              "flex items-center gap-1.5 text-xs leading-tight transition-colors",
              met ? "text-emerald-400" : "text-muted-foreground/70"
            )}
          >
            {met ? (
              <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <X className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            <span>{text}</span>
            <span className="sr-only">{met ? " (met)" : " (not met)"}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Password input with show/hide toggle, optional inline error/helper text and
 * an optional live requirement checklist for new passwords.
 */
export default function PasswordField({
  id,
  name,
  label,
  value,
  onChange,
  autoComplete = "current-password",
  placeholder = "",
  required = false,
  maxLength = 128,
  autoFocus = false,
  disabled = false,
  error = "",
  helper = "",
  showChecklist = false,
  inputClassName = "",
  className = "",
}) {
  const [visible, setVisible] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const labelText = typeof label === "string" && label ? label.toLowerCase() : "password";
  const describedBy = [
    error ? `${id}-error` : null,
    showChecklist ? `${id}-checklist` : null,
    helper ? `${id}-helper` : null,
    capsLockOn ? `${id}-caps-lock` : null,
  ]
    .filter(Boolean)
    .join(" ");

  const handleCapsLock = (event) => {
    try {
      setCapsLockOn(!!event.getModifierState?.("CapsLock"));
    } catch {
      // getModifierState is not available on every synthetic event.
    }
  };

  return (
    <div className={className}>
      {label && (
        <label
          htmlFor={id}
          className="mb-1.5 block text-xs font-medium text-muted-foreground"
        >
          {label}
        </label>
      )}
      <div className="relative">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required={required}
          maxLength={maxLength}
          autoFocus={autoFocus}
          disabled={disabled}
          value={value}
          onChange={(event) => {
            if (typeof onChange === "function") onChange(event);
          }}
          onKeyDown={handleCapsLock}
          onKeyUp={handleCapsLock}
          onBlur={() => setCapsLockOn(false)}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={cn(
            PASSWORD_INPUT_CLASS,
            inputClassName,
            "pr-14",
            error && "border-red-500/60 focus:border-red-500/70 focus:ring-red-500/20"
          )}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={`${visible ? "Hide" : "Show"} ${labelText}`}
          aria-pressed={visible}
          disabled={disabled}
          className="absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 disabled:opacity-50"
        >
          {visible ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
      {capsLockOn && (
        <p
          id={`${id}-caps-lock`}
          className="mt-1.5 flex items-center gap-1.5 text-xs leading-relaxed text-amber-300"
        >
          <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
          Caps Lock is on.
        </p>
      )}
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="mt-1.5 flex items-start gap-1.5 text-xs leading-relaxed text-red-300"
        >
          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      {showChecklist && <PasswordChecklist password={value} id={`${id}-checklist`} />}
      {helper && (
        <p
          id={`${id}-helper`}
          className="mt-1.5 text-xs leading-relaxed text-muted-foreground/80"
        >
          {helper}
        </p>
      )}
    </div>
  );
}
