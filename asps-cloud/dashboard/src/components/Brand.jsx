export default function Brand({ className = "" }) {
  return (
    <a className={`flex items-center gap-3 text-inherit no-underline ${className}`} href="/">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#2e63d3] text-xl font-extrabold text-white">
        A
      </span>
      <span className="grid gap-px">
        <strong className="font-sans text-base tracking-[0.08em]">ASPS</strong>
        <small className="text-xs text-[#748096]">Cloud Monitor</small>
      </span>
    </a>
  );
}
