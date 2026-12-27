import { TeamLogo } from "@/components/team-logo";
import {
  END_ZONE_PCT,
  catchYardLine,
  fieldX,
  firstDownYardLine,
  paintedYardNumber,
  redZoneRange,
} from "@/lib/field";
import type { LivePlay, LiveTeam } from "@/nfl/live-types";

export const YAC_COLOR = "#34d399";

const TEN_YARD_LINES = [10, 20, 30, 40, 50, 60, 70, 80, 90];
const FIVE_YARD_LINES = [5, 15, 25, 35, 45, 55, 65, 75, 85, 95];

function luminance(hex: string): number {
  const [r, g, b] = [0, 2, 4].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const HEX = /^[0-9a-f]{6}$/i;

/**
 * A team's colour as a CSS value. With `onDark`, near-black primaries (Bears
 * navy, Raiders black…) swap to the alternate colour so bars stay visible.
 */
export function teamColor(
  team: LiveTeam,
  fallback = "#374151",
  onDark = false,
): string {
  const primary = team.color && HEX.test(team.color) ? team.color : null;
  const alt = team.altColor && HEX.test(team.altColor) ? team.altColor : null;
  if (
    onDark &&
    primary &&
    alt &&
    luminance(primary) < 0.12 &&
    luminance(alt) > luminance(primary)
  ) {
    return `#${alt}`;
  }
  return primary ? `#${primary}` : fallback;
}

function EndZone({
  team,
  side,
  compact,
}: {
  team: LiveTeam;
  side: "left" | "right";
  compact: boolean;
}) {
  const color = teamColor(team, side === "left" ? "#0369a1" : "#047857");
  return (
    <div
      className={`absolute inset-y-0 flex items-center justify-center overflow-hidden ${
        side === "left" ? "left-0 rounded-l-lg" : "right-0 rounded-r-lg"
      }`}
      style={{
        width: `${END_ZONE_PCT}%`,
        background: `repeating-linear-gradient(135deg, rgba(255,255,255,0.07) 0 6px, transparent 6px 12px), linear-gradient(${side === "left" ? "90deg" : "270deg"}, ${color}, ${color}dd)`,
      }}
    >
      <span
        className={`font-black tracking-[0.25em] text-white uppercase drop-shadow-[0_1px_1px_rgba(0,0,0,0.6)] ${
          compact ? "text-[9px]" : "text-xs sm:text-sm"
        }`}
        style={{
          writingMode: "vertical-rl",
          transform: side === "left" ? "rotate(180deg)" : undefined,
        }}
      >
        {team.name || team.abbr}
      </span>
    </div>
  );
}

/**
 * Field graphic: end zones in team colours, yard and hash marks, the drive so
 * far, the line of scrimmage, the first-down line, the red zone and an arrow
 * for the last play.
 */
export function LiveField({
  home,
  away,
  yardLine,
  distance,
  possessionTeamId,
  isRedZone,
  driveStartYardLine,
  lastPlay,
  compact = false,
}: {
  home: LiveTeam;
  away: LiveTeam;
  yardLine: number | null;
  distance: number | null;
  possessionTeamId: string | null;
  isRedZone: boolean;
  driveStartYardLine?: number | null;
  lastPlay: LivePlay | null;
  compact?: boolean;
}) {
  const offense =
    possessionTeamId === home.id
      ? home
      : possessionTeamId === away.id
        ? away
        : null;
  const offenseIsHome = offense === home;
  const hasBall = yardLine != null && offense != null;

  const firstDown =
    hasBall && distance != null && distance > 0
      ? firstDownYardLine(yardLine, distance, offenseIsHome)
      : null;
  const [rzLo, rzHi] = redZoneRange(offenseIsHome);

  const drive =
    hasBall && driveStartYardLine != null && driveStartYardLine !== yardLine
      ? {
          left: Math.min(fieldX(driveStartYardLine), fieldX(yardLine)),
          width: Math.abs(fieldX(driveStartYardLine) - fieldX(yardLine)),
          start: fieldX(driveStartYardLine),
        }
      : null;

  const arrow =
    lastPlay?.startYardLine != null &&
    lastPlay.endYardLine != null &&
    lastPlay.startYardLine !== lastPlay.endYardLine
      ? {
          from: fieldX(lastPlay.startYardLine),
          to: fieldX(lastPlay.endYardLine),
        }
      : null;
  const arrowColor = lastPlay?.isTurnover
    ? "#f87171"
    : lastPlay?.isPenalty
      ? "#fbbf24"
      : "#ffffff";

  // A catch with yards after it: the pass flies to the catch spot, then the
  // run after the catch is drawn along the turf.
  const yac = lastPlay?.yardsAfterCatch ?? 0;
  const playByHome = lastPlay?.teamId === home.id;
  const catchX =
    arrow &&
    lastPlay?.endYardLine != null &&
    yac > 0 &&
    (playByHome || lastPlay.teamId === away.id)
      ? fieldX(catchYardLine(lastPlay.endYardLine, yac, playByHome))
      : null;
  const airTo = catchX ?? arrow?.to ?? 0;
  const hasAir = arrow != null && Math.abs(airTo - arrow.from) > 0.3;
  const headColor = catchX != null ? YAC_COLOR : arrowColor;

  const playingField = {
    left: `${END_ZONE_PCT}%`,
    width: `${100 - 2 * END_ZONE_PCT}%`,
  };
  const yardTicks =
    "repeating-linear-gradient(90deg, rgba(255,255,255,0.45) 0 1px, transparent 1px 1%)";

  return (
    <div className="select-none">
      <div className={`relative ${compact ? "h-24" : "h-28 sm:h-32"}`}>
        {/* Turf: alternating 5-yard mowing stripes */}
        <div
          className="absolute inset-0 rounded-lg ring-1 ring-black/50"
          style={{
            background: `radial-gradient(ellipse at center, rgba(255,255,255,0.06), rgba(0,0,0,0.25)), repeating-linear-gradient(90deg, #15803d 0, #15803d ${100 / 24}%, #16a34a ${100 / 24}%, #16a34a ${100 / 12}%)`,
          }}
        />

        {/* One-yard ticks along the sidelines and the hash marks */}
        {[
          "top-0 h-[6%]",
          "bottom-0 h-[6%]",
          "top-[33%] h-[4%]",
          "top-[63%] h-[4%]",
        ].map((pos) => (
          <div
            key={pos}
            className={`absolute ${pos}`}
            style={{ ...playingField, background: yardTicks }}
          />
        ))}

        {hasBall && isRedZone && (
          <div
            className="absolute inset-y-0 bg-red-500/25"
            style={{
              left: `${fieldX(rzHi)}%`,
              width: `${fieldX(rzLo) - fieldX(rzHi)}%`,
            }}
          />
        )}

        <EndZone team={away} side="left" compact={compact} />
        <EndZone team={home} side="right" compact={compact} />

        {[0, 100].map((y) => (
          <div
            key={y}
            className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-white"
            style={{ left: `${fieldX(y)}%` }}
          />
        ))}
        {TEN_YARD_LINES.map((y) => (
          <div
            key={y}
            className="absolute inset-y-0 w-px bg-white/60"
            style={{ left: `${fieldX(y)}%` }}
          />
        ))}
        {FIVE_YARD_LINES.map((y) => (
          <div
            key={y}
            className="absolute inset-y-0 w-px bg-white/25"
            style={{ left: `${fieldX(y)}%` }}
          />
        ))}
        {TEN_YARD_LINES.map((y) => (
          <span
            key={`n${y}`}
            className={`absolute bottom-[10%] -translate-x-1/2 font-bold text-white/45 ${compact ? "text-[9px]" : "text-[10px] sm:text-xs"}`}
            style={{ left: `${fieldX(y)}%` }}
          >
            {paintedYardNumber(y)}
          </span>
        ))}

        {/* The drive so far, in the offense's colour */}
        {drive && offense && (
          <>
            <div
              className="absolute top-[40%] h-[20%] rounded-sm opacity-70"
              style={{
                left: `${drive.left}%`,
                width: `${drive.width}%`,
                background: `linear-gradient(90deg, ${teamColor(offense, "#38bdf8", true)}cc, ${teamColor(offense, "#38bdf8", true)})`,
                boxShadow: "0 0 0 1px rgba(255,255,255,0.35)",
              }}
            />
            <div
              className="absolute top-[36%] h-[28%] w-[2px] -translate-x-1/2 bg-white/80"
              style={{ left: `${drive.start}%` }}
              title="Drive start"
            />
          </>
        )}

        {firstDown != null && (
          <div
            className="absolute inset-y-0 w-[3px] -translate-x-1/2 bg-yellow-300 shadow-[0_0_8px_rgba(253,224,71,0.9)]"
            style={{ left: `${fieldX(firstDown)}%` }}
            title="First down"
          />
        )}
        {hasBall && (
          <div
            className="absolute inset-y-0 w-[3px] -translate-x-1/2 bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]"
            style={{ left: `${fieldX(yardLine)}%` }}
            title="Line of scrimmage"
          />
        )}

        {arrow && (
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden
          >
            {hasAir && (
              <path
                d={`M ${arrow.from} 78 Q ${(arrow.from + airTo) / 2} ${compact ? 55 : 50} ${airTo} 78`}
                fill="none"
                stroke={arrowColor}
                strokeWidth={2.5}
                strokeDasharray={
                  catchX != null ||
                  lastPlay?.type?.toLowerCase().includes("pass")
                    ? "5 3"
                    : undefined
                }
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
              />
            )}
            {catchX != null && (
              <path
                d={`M ${catchX} 78 L ${arrow.to} 78`}
                fill="none"
                stroke={YAC_COLOR}
                strokeWidth={3.5}
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
              />
            )}
          </svg>
        )}
        {catchX != null && (
          <span
            className="absolute top-[78%] h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
            style={{ left: `${catchX}%`, boxShadow: `0 0 0 2px ${YAC_COLOR}` }}
            title="Catch"
            aria-hidden
          />
        )}
        {arrow && (
          <span
            className="absolute top-[78%] -translate-x-1/2 -translate-y-1/2 text-[10px] leading-none drop-shadow"
            style={{ left: `${arrow.to}%`, color: headColor }}
            aria-hidden
          >
            {arrow.to > arrow.from ? "▶" : "◀"}
          </span>
        )}
        {arrow &&
          !compact &&
          lastPlay?.yards != null &&
          (lastPlay.yards !== 0 || catchX != null) && (
            <span
              className="absolute top-[44%] -translate-x-1/2 -translate-y-full rounded bg-gray-950/85 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-white ring-1 ring-white/20"
              style={{ left: `${(arrow.from + arrow.to) / 2}%` }}
            >
              {lastPlay.yards > 0 ? "+" : ""}
              {lastPlay.yards} yds
              {catchX != null && (
                <span style={{ color: YAC_COLOR }}> · {yac} YAC</span>
              )}
            </span>
          )}

        {/* Ball marker: the offense's logo pinned over the line of scrimmage */}
        {hasBall && offense && (
          <div
            className={`absolute flex -translate-x-1/2 flex-col items-center drop-shadow-lg ${compact ? "-top-1 scale-75 origin-top" : "-top-2"}`}
            style={{ left: `${fieldX(yardLine)}%` }}
          >
            <div className="rounded-full bg-gray-950 p-0.5 ring-2 ring-sky-400">
              <TeamLogo abbr={offense.abbr} size="sm" />
            </div>
            <span className="-mt-px h-0 w-0 border-x-[5px] border-t-[6px] border-x-transparent border-t-sky-400" />
          </div>
        )}
      </div>

      {!compact && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-gray-400">
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-[3px] bg-sky-400" /> Line of scrimmage
          </span>
          {firstDown != null && (
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-[3px] bg-yellow-300" /> First down
            </span>
          )}
          {drive && offense && (
            <span className="flex items-center gap-1">
              <span
                className="h-2 w-4 rounded-sm"
                style={{ background: teamColor(offense, "#38bdf8", true) }}
              />{" "}
              This drive
            </span>
          )}
          {arrow && (
            <span className="flex items-center gap-1">
              <span style={{ color: arrowColor }}>⤳</span> Last play
            </span>
          )}
          {catchX != null && (
            <span className="flex items-center gap-1">
              <span
                className="h-[3px] w-4 rounded-full"
                style={{ background: YAC_COLOR }}
              />{" "}
              After the catch
            </span>
          )}
        </div>
      )}
    </div>
  );
}
