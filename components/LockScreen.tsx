"use client";

import { useState, type FormEvent } from "react";
import { setPassword } from "@/lib/api";
import { LockIcon } from "./Icons";

export function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!value || checking) return;
    setChecking(true);
    setError("");
    try {
      const response = await fetch("/api/auth", { method: "POST", headers: { "x-app-password": value } });
      if (response.ok) {
        setPassword(value);
        onUnlock();
      } else {
        setError("Code d'accès incorrect.");
      }
    } catch {
      setError("Connexion impossible. Réessayez.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <main className="page">
      <div className="card lock">
        <span className="dropzone-icon" style={{ margin: "0 auto" }}>
          <LockIcon size={20} />
        </span>
        <h1>Accès protégé</h1>
        <p>Saisissez le code d'accès pour utiliser l'application.</p>
        <form onSubmit={submit}>
          <input
            className="text-input"
            type="password"
            autoFocus
            autoComplete="current-password"
            aria-label="Code d'accès"
            placeholder="Code d'accès"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <button className="btn primary" type="submit" disabled={!value || checking}>
            Entrer
          </button>
        </form>
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
