const statusLabels = {
  pending: "Ожидает подтверждения",
  approved: "Одобрено",
  rejected: "Отклонено",
  online: "В сети",
  offline: "Не в сети"
};

const statusStyles = {
  online: "bg-[#e8f7f0] text-[#16875b] [&_.status-dot]:bg-[#20b279]",
  pending: "bg-[#fff4df] text-[#a36c13] [&_.status-dot]:bg-[#e6a23c]",
  approved: "bg-[#fff4df] text-[#a36c13] [&_.status-dot]:bg-[#e6a23c]",
  rejected: "bg-[#fff0ef] text-[#b84d4d] [&_.status-dot]:bg-[#e36262]",
  offline: "bg-[#f1f3f6] text-[#667287] [&_.status-dot]:bg-[#97a1b1]"
};

export default function StatusBadge({ status }) {
  const normalized = status || "offline";
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-semibold ${statusStyles[normalized] || statusStyles.offline}`}>
      <span className="status-dot h-1.5 w-1.5 rounded-full bg-[#98a2b3]" />
      {statusLabels[normalized] || normalized}
    </span>
  );
}
