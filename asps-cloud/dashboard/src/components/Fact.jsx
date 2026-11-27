export default function Fact({ label, value }) {
  return (
    <div className="grid min-w-0 gap-1.5 rounded-lg border border-[#edf0f5] bg-[#fbfcfe] p-3">
      <span className="truncate text-[9px] text-[#8a95a6]">{label}</span>
      <strong className="truncate text-xs text-[#334159]">{value}</strong>
    </div>
  );
}
