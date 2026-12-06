// A row of ECU cards: icon, name, address and ID. Used to pick the ECU for live data and to start a
// fault-code read; the same look in both places.

export type UnitId = "ecm" | "tcm" | "awd" | "abs";

/// Address and the ID seen on the FX35, shown under each name.
const SUB: Record<UnitId, string> = {
  ecm: "10 · 1CG071",
  tcm: "18 · CL101",
  awd: "22 · CG100",
  abs: "28 · CG100",
};

function Icon({ unit }: { unit: UnitId }) {
  const common = { width: 26, height: 26, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (unit) {
    case "ecm":
      // An engine block: valve cover, sides, mount.
      return (
        <svg {...common} aria-hidden="true">
          <path d="M3 10h2V8h3V6h6v2h3l2 2h2v6h-2l-2 2H8l-3-3H3z" />
          <path d="M9 6V4h4v2" />
          <path d="M9 12h6" />
        </svg>
      );
    case "tcm": {
      // A gear.
      const teeth = Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        return `M${12 + 6.2 * Math.cos(a)} ${12 + 6.2 * Math.sin(a)}L${12 + 9 * Math.cos(a)} ${12 + 9 * Math.sin(a)}`;
      }).join("");
      return (
        <svg {...common} aria-hidden="true">
          <circle cx="12" cy="12" r="6.2" />
          <circle cx="12" cy="12" r="2.4" />
          <path d={teeth} strokeWidth={2.6} />
        </svg>
      );
    }
    case "awd":
      // Four wheels on two axles joined by a shaft.
      return (
        <svg {...common} aria-hidden="true">
          <rect x="2.5" y="3" width="4" height="6" rx="1" />
          <rect x="17.5" y="3" width="4" height="6" rx="1" />
          <rect x="2.5" y="15" width="4" height="6" rx="1" />
          <rect x="17.5" y="15" width="4" height="6" rx="1" />
          <path d="M6.5 6h11M6.5 18h11M12 6v12" />
          <circle cx="12" cy="12" r="1.8" />
        </svg>
      );
    case "abs":
      // A brake disc with its caliper.
      return (
        <svg {...common} aria-hidden="true">
          <circle cx="11" cy="13" r="8" />
          <circle cx="11" cy="13" r="2.6" />
          <path d="M16.5 4.2a9.5 9.5 0 0 1 4.3 5.3" strokeWidth={3.2} />
        </svg>
      );
  }
}

interface Props {
  units: readonly UnitId[];
  names: Record<string, string>;
  /// The chosen card (live data); none for action cards (fault codes).
  value?: UnitId;
  /// The card whose action runs: it pulses and says so.
  busy?: UnitId | null;
  busyText?: string;
  disabled?: boolean;
  onPick(u: UnitId): void;
}

export function UnitCards({ units, names, value, busy, busyText, disabled, onPick }: Props) {
  return (
    <div className="unit-cards" role={value ? "radiogroup" : undefined}>
      {units.map((u) => {
        const active = value === u;
        return (
          <button
            key={u}
            type="button"
            role={value ? "radio" : undefined}
            aria-checked={value ? active : undefined}
            className={`unit-card${active ? " active" : ""}${busy === u ? " busy" : ""}`}
            disabled={disabled && !active}
            onClick={() => !active && onPick(u)}
          >
            <Icon unit={u} />
            <span className="unit-card-text">
              <b>{busy === u && busyText ? busyText : names[u]}</b>
              <small className="num">{SUB[u]}</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}
