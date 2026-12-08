"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api-client";
import type { HouseholdMember } from "@/lib/grocery";
import { Failure } from "./grocery-forms";
export function SettingsPage({
  email,
  username: initialUsername,
  userId,
  ready,
  onDone,
  onLeft,
}: {
  email: string;
  username?: string | null;
  userId?: string;
  ready: boolean;
  onDone: () => Promise<void>;
  onLeft: () => void;
}) {
  type Settings = {
    household: { name: string };
    role: string;
    invite: { code: string; expires_at: string } | null;
    members: number;
    member_names?: HouseholdMember[];
    profiles_ready?: boolean;
  };
  const [settings, setSettings] = useState<Settings | null>(null);
  const [name, setName] = useState("");
  const [username, setUsername] = useState(initialUsername ?? "");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const data: Settings = await request("/api/household");
    setSettings(data);
    setName(data.household.name);
  };
  useEffect(() => {
    let active = true;
    request("/api/household")
      .then((data: Settings) => {
        if (active) {
          setSettings(data);
          setName(data.household.name);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save settings.");
    } finally {
      setBusy(false);
    }
  }
  function removeMember(member: HouseholdMember) {
    const who = member.username ? `@${member.username}` : "this member";
    if (
      !confirm(
        `Remove ${who} from your household? They lose access and your invitation code is replaced. Items and purchases they added stay.`,
      )
    )
      return;
    void run(async () => {
      await request(`/api/members/${member.user_id}`, "DELETE", {});
      setMessage("Member removed. Your invitation code was replaced.");
      await load();
      await onDone();
    });
  }
  function leave() {
    if (
      !confirm(
        `Leave ${name}? You need an invitation code to rejoin. Items and purchases you added stay.`,
      )
    )
      return;
    void run(async () => {
      await request("/api/members/me", "DELETE", {});
      onLeft();
    });
  }
  return (
    <div className="settings-form">
      <Failure error={error} />
      {message && (
        <p className="success" role="status">
          {message}
        </p>
      )}
      {!settings && !error && <p>Loading settings...</p>}
      {settings && (
        <>
          <section className="panel">
            <h2>Household</h2>
            <p className="hint">
              {settings.members} {settings.members === 1 ? "member" : "members"}{" "}
              share this space.
            </p>
            <ul className="member-list" aria-label="Household members">
              {(settings.member_names ?? []).map((member) => (
                <li key={member.user_id}>
                  <span>
                    {member.username
                      ? `@${member.username}`
                      : "Username not set"}
                    {member.user_id === userId ? " (you)" : ""}
                  </span>
                  <small>{member.role === "owner" ? "Owner" : "Member"}</small>
                  {ready &&
                    settings.role === "owner" &&
                    member.role !== "owner" && (
                      <button
                        className="text-button danger-text"
                        disabled={busy}
                        aria-label={`Remove ${member.username ? `@${member.username}` : "member without a username"}`}
                        onClick={() => removeMember(member)}
                      >
                        Remove
                      </button>
                    )}
                </li>
              ))}
            </ul>
            {settings.role === "owner" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    await request("/api/household", "PATCH", { name });
                    await onDone();
                    setMessage("Household name updated.");
                  });
                }}
              >
                <label>
                  Household name
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={120}
                    required
                  />
                </label>
                <button className="button" disabled={busy}>
                  Save name
                </button>
              </form>
            ) : (
              ready && (
                <button
                  className="button danger-text"
                  disabled={busy}
                  onClick={leave}
                >
                  Leave household
                </button>
              )
            )}
          </section>
          {settings.role === "owner" && (
            <section className="panel">
              <h2>Invite family</h2>
              <p className="hint">
                Share this code privately. It expires after seven days.
              </p>
              {settings.invite && (
                <>
                  <code className="invite-code">{settings.invite.code}</code>
                  <p className="hint">
                    Expires{" "}
                    {new Date(settings.invite.expires_at).toLocaleDateString(
                      "en-MY",
                      { timeZone: "Asia/Kuala_Lumpur" },
                    )}
                  </p>
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await navigator.clipboard.writeText(
                          settings.invite!.code,
                        );
                        setMessage("Invitation code copied.");
                      })
                    }
                  >
                    Copy code
                  </button>
                </>
              )}
              <button
                className="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await request("/api/household", "PATCH", {
                      rotate_invite: true,
                    });
                    await load();
                    setMessage(
                      "New invitation code generated. Previous codes no longer work.",
                    );
                  })
                }
              >
                {settings.invite
                  ? "Replace invitation code"
                  : "Generate invitation code"}
              </button>
            </section>
          )}
        </>
      )}
      <section className="panel">
        <h2>Account</h2>
        <p className="account-email">{email}</p>
        {settings?.profiles_ready && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const profile: { username: string } = await request(
                  "/api/profile",
                  "PATCH",
                  { username },
                );
                setUsername(profile.username);
                setSettings((current) =>
                  current
                    ? {
                        ...current,
                        member_names: current.member_names?.map((member) =>
                          member.user_id === userId
                            ? { ...member, username: profile.username }
                            : member,
                        ),
                      }
                    : current,
                );
                await onDone();
                setMessage(
                  "Username saved. Your family can now identify your items and purchases.",
                );
              });
            }}
          >
            <label>
              Username
              <input
                name="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="nickname"
                minLength={3}
                maxLength={24}
                pattern="[A-Za-z0-9_]{3,24}"
                placeholder="e.g. wan_afiq"
                required
              />
            </label>
            <p className="hint">
              The name your family sees. Use 3-24 letters, numbers or
              underscores.
            </p>
            <button className="button" disabled={busy}>
              Save username
            </button>
          </form>
        )}
        {settings && !settings.profiles_ready && (
          <p className="hint">
            Usernames need a database update. Ask the website owner to finish
            setup.
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fd = new FormData(form);
            void run(async () => {
              if (fd.get("password") !== fd.get("confirm"))
                throw new Error("Passwords do not match.");
              await request("/auth/session", "POST", {
                action: "password",
                password: fd.get("password"),
              });
              form.reset();
              setMessage("Password updated.");
            });
          }}
        >
          <label>
            New password
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={6}
              maxLength={128}
              required
            />
          </label>
          <label>
            Confirm password
            <input
              name="confirm"
              type="password"
              autoComplete="new-password"
              minLength={6}
              maxLength={128}
              required
            />
          </label>
          <p className="hint">Use at least 6 characters.</p>
          <button className="button" disabled={busy}>
            Change password
          </button>
        </form>
      </section>
    </div>
  );
}
