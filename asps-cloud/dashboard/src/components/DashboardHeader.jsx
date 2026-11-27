import Brand from "./Brand";

export default function DashboardHeader({ refreshing, onRefresh, onLogout }) {
  return (
    <header className="flex min-h-[72px] items-center justify-between border-b border-[#e7ebf2] bg-white px-4 sm:px-6 xl:px-9">
      <Brand className="topbar-brand" />
      <div className="flex items-center gap-2 sm:gap-4">
        <span className="hidden text-xs text-[#8a94a5] sm:inline">Автообновление · 30 сек</span>
        <button
          className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-[#e1e6ef] bg-white px-3 text-xs font-semibold text-[#47546b] transition hover:border-[#cbd6e8] hover:bg-[#f8faff] disabled:cursor-wait disabled:opacity-60"
          onClick={onRefresh}
          disabled={refreshing}
        >
          <span className={refreshing ? "animate-spin" : ""}>↻</span>
          Обновить
        </button>
        <button
          className="inline-flex min-h-9 items-center justify-center rounded-lg border border-[#e1e6ef] bg-white px-3 text-xs font-semibold text-[#47546b] transition hover:border-[#cbd6e8] hover:bg-[#f8faff]"
          onClick={onLogout}
        >
          Выйти
        </button>
      </div>
    </header>
  );
}
