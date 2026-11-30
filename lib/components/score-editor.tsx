"use client";

import { useState, type FormEvent } from "react";
import { type PlayerGameData, type SessionData } from "../types";

export default function ScoreEditor({ sessionID, player, onSaved }: {
    sessionID: string;
    player: PlayerGameData;
    onSaved: (session: SessionData) => void;
}) {
    // Keep unfinished edits separate from incoming WebSocket scores.
    const [draft, setDraft] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const value = draft ?? String(player.gameScore);

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const gameScore = Number(value);
        if (value.trim() === "" || !Number.isInteger(gameScore)
            || gameScore < 0 || gameScore > 2147483647) {
            setError("Enter a whole number between 0 and 2147483647.");
            return;
        }

        setSaving(true);
        setError("");
        try {
            const response = await fetch(
                `/api/sessions/${encodeURIComponent(sessionID)}/players/${encodeURIComponent(player.playerID)}`,
                {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ gameScore }),
                },
            );
            if (!response.ok) {
                const body = await response.json().catch(() => null);
                throw new Error(body?.error ?? "Unable to save score. Try again.");
            }
            onSaved(await response.json() as SessionData);
            setDraft(null);
        } catch (error) {
            setError(error instanceof Error ? error.message : "Unable to save score.");
        } finally {
            setSaving(false);
        }
    }

    return (
        <form onSubmit={save}>
            <div className="flex items-center gap-2">
                <input
                    type="number"
                    min={0}
                    max={2147483647}
                    step={1}
                    required
                    value={value}
                    onChange={(event) => setDraft(event.target.value)}
                    aria-label={`Score for ${player.name}`}
                    disabled={saving}
                    className="w-24 rounded border p-1"
                />
                <button
                    type="submit"
                    disabled={saving || value.trim() === "" || Number(value) === player.gameScore}
                    className="rounded border px-2 py-1 disabled:opacity-50"
                >
                    {saving ? "Saving…" : "Save"}
                </button>
            </div>
            {error && <p role="alert" className="text-red-600 whitespace-normal">{error}</p>}
        </form>
    );
}
