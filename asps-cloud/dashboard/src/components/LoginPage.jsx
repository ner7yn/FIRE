import { useState } from "react";

export default function LoginPage({ onLogin, error }) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    await onLogin(login, password);
    setBusy(false);
  };

  return (
    <main className="grid min-h-screen place-items-center bg-[radial-gradient(circle_at_15%_15%,rgba(91,135,222,0.1),transparent_31%),#f5f7fb] p-5">
      <form onSubmit={submit} className="grid w-full max-w-[390px] gap-3.5 rounded-2xl border border-[#e7ebf2] bg-white p-8 shadow-[0_18px_50px_rgba(20,35,65,0.08)]">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#2e63d3] text-xl font-extrabold text-white">A</span>
        <p className="m-0 text-[10px] font-bold tracking-[0.13em] text-[#8994a7]">ПЛАТФОРМА МОНИТОРИНГА</p>
        <h1 className="m-0 text-[26px] font-bold tracking-tight">ASPS Cloud</h1>
        <p className="-mt-2 mb-1 text-sm text-[#748096]">Войдите, чтобы просматривать состояние устройств.</p>
        <label className="grid gap-1.5 text-xs font-semibold text-[#58657a]">
          Логин
          <input
            className="h-10 rounded-lg border border-[#e0e6ef] px-3 text-sm text-[#25334b] outline-none focus:border-[#75a0ee] focus:ring-4 focus:ring-blue-100"
            value={login}
            onChange={(event) => setLogin(event.target.value)}
            autoComplete="username"
            required
          />
        </label>
        <label className="grid gap-1.5 text-xs font-semibold text-[#58657a]">
          Пароль
          <input
            className="h-10 rounded-lg border border-[#e0e6ef] px-3 text-sm text-[#25334b] outline-none focus:border-[#75a0ee] focus:ring-4 focus:ring-blue-100"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {error && <p className="m-0 rounded-md border border-[#f2d5d3] bg-[#fff5f4] p-2 text-xs text-[#a94442]" role="alert">{error}</p>}
        <button
          className="mt-1 flex min-h-11 w-full items-center justify-center rounded-lg bg-[#2e63d3] px-3 text-sm font-semibold text-white transition hover:bg-[#2456bd] disabled:cursor-wait disabled:opacity-60"
          disabled={busy}
        >
          {busy ? "Входим..." : "Войти"}
        </button>
        <span className="text-center text-[10px] text-[#9aa3b0]">Защищённый доступ администратора</span>
      </form>
    </main>
  );
}
