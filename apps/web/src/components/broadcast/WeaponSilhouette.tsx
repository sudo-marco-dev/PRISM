import React from "react";

interface WeaponSilhouetteProps {
  category: string;
  className?: string;
}

export const WeaponSilhouette: React.FC<WeaponSilhouetteProps> = ({
  category,
  className = "w-7 h-3",
}) => {
  switch (category) {
    case "SMG":
      return (
        <svg viewBox="0 0 36 14" fill="currentColor" className={className} aria-hidden="true">
          <path d="M2 5h19v3H18l-1 4h-2.5l.8-4H11l-1 3H7.5l.8-3H5L3 10H1.5V5zm20 1h7v1.5h-7V6zm8 .2h3v1.1h-3V6.2z" />
        </svg>
      );
    case "SR":
    case "Marksman":
      return (
        <svg viewBox="0 0 40 14" fill="currentColor" className={className} aria-hidden="true">
          <path d="M1 6h14l1-2h6v1.5h15v1.3H22v1.2h-4l-1 3h-2.5l.6-3H9l-3 2.5H1.5L3 7.5H1V6zm13-3.5h7v1.2h-7V2.5z" />
        </svg>
      );
    case "LMG":
      return (
        <svg viewBox="0 0 38 14" fill="currentColor" className={className} aria-hidden="true">
          <path d="M2 5h22v3.5h11v1.2H24l-.5 2.8h-5v-2.8h-4l-1 3H11l.7-3H7L4 11H2V5zm13-2h5v1.5h-5V3z" />
        </svg>
      );
    case "SG":
      return (
        <svg viewBox="0 0 36 14" fill="currentColor" className={className} aria-hidden="true">
          <path d="M2 6.5L7 5h26v1.8H19v1.5H9.5L4 11H1.5l1.5-3.2L2 6.5z" />
        </svg>
      );
    case "Pistol":
      return (
        <svg viewBox="0 0 24 14" fill="currentColor" className={className} aria-hidden="true">
          <path d="M4 4h14v2.8H10l-1.5 5H5.5l1.4-5H4V4z" />
        </svg>
      );
    case "Melee":
      return (
        <svg viewBox="0 0 28 14" fill="currentColor" className={className} aria-hidden="true">
          <path d="M3 9.5L19 2l4 1.5-14 7.5-2.5 1L2 10.5l1-1z" />
        </svg>
      );
    case "Operator":
      return (
        <svg viewBox="0 0 28 14" fill="currentColor" className={className} aria-hidden="true">
          <path d="M14 1.5l3.2 4 4.8.6-3.4 3.2.8 4.2-4.4-2.1-4.4 2.1.8-4.2L8 6.1l4.8-.6 3.2-4z" />
        </svg>
      );
    case "Launcher":
      return (
        <svg viewBox="0 0 38 14" fill="currentColor" className={className} aria-hidden="true">
          <path d="M2 5h26l4-1.5v7L28 9H22l-1 3.5h-2.5L19.2 9H11v2H8V9H2V5zm29-2l4 1.5v5l-4 1.5V3z" />
        </svg>
      );
    case "Smoke":
      return (
        <svg viewBox="0 0 20 14" fill="currentColor" className={className} aria-hidden="true">
          <rect x="6" y="4.5" width="8" height="8" rx="1.5" />
          <path d="M8 2h4v2H8zM14.5 2.5a2 2 0 110 3.2" />
        </svg>
      );
    case "Trophy":
      return (
        <svg viewBox="0 0 20 14" fill="currentColor" className={className} aria-hidden="true">
          <path d="M9 2h2v3h3v1.8h-3v2.5l3.5 3.2h-2L10 10.2 7.5 12.5h-2L9 9.3V6.8H6V5h3V2z" />
        </svg>
      );
    case "Tactical":
      return (
        <svg viewBox="0 0 20 14" fill="currentColor" className={className} aria-hidden="true">
          <rect x="7" y="4" width="6" height="8.5" rx="2" />
          <path d="M8 1.5h4v2H8zM4 6h2v1.2H4zm10 0h2v1.2h-2z" />
        </svg>
      );
    case "Lethal":
      return (
        <svg viewBox="0 0 20 14" fill="currentColor" className={className} aria-hidden="true">
          <circle cx="10" cy="8.2" r="4.5" />
          <path d="M8.5 1.8h3v1.8h-3zM12 2.2l2.5 1.4-.6 1-2.2-1.2z" />
        </svg>
      );
    case "Scorestreak":
      return (
        <svg viewBox="0 0 28 14" fill="currentColor" className={className} aria-hidden="true">
          <path d="M3 7l6-4h10l6 4-6 4H9L3 7zm9-1.5v3l4-1.5-4-1.5z" />
        </svg>
      );
    case "Unknown":
      return (
        <svg viewBox="0 0 20 14" fill="none" stroke="currentColor" strokeWidth="1.5" className={className} aria-hidden="true">
          <circle cx="10" cy="7" r="4.2" />
          <path d="M10 1v2.2M10 10.8V13M4 7h2.2M13.8 7H16" />
        </svg>
      );
    case "AR":
    default:
      return (
        <svg viewBox="0 0 38 14" fill="currentColor" className={className} aria-hidden="true">
          <path d="M2 5.2h18.5l1-1.5h3v1.5H36v1.4H24.5v1.5h-4.8l-1 4.2h-2.6l.8-4.2h-4.8l-1 3.2H8.6l.8-3.2H6L3 10.5H1.5V5.2z" />
        </svg>
      );
  }
};

interface ScorestreakIconProps {
  itemId: number;
  className?: string;
}

export const ScorestreakIcon: React.FC<ScorestreakIconProps> = ({
  itemId,
  className = "w-3.5 h-3.5",
}) => {
  const baseId =
    itemId >= 60_010_000 && itemId < 61_000_000
      ? 60_000_000 + Math.floor((itemId - 60_000_000) / 10_000)
      : itemId;
  // Predator Missile
  if (baseId === 60000003) {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12.5 1.5l2 2-4.5 4.5.8 3.5-2.3 2.3-1.2-3-2.9-2.9-3-1.2 2.3-2.3 3.5.8L12.5 1.5zM2.5 11.5l2 2-2.5.5.5-2.5z" />
      </svg>
    );
  }
  // Hunter Killer Drone / Swarm
  if (baseId === 60000006 || baseId === 60000022) {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <path d="M8 1.5l6.5 10.5L8 9.2 1.5 12 8 1.5zm0 9.6l3 2.4H5l3-2.4z" />
      </svg>
    );
  }
  // EMP Systems
  if (baseId === 60000019) {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <path d="M9.5 1L3.5 9h4l-1 6 6-8h-4l1-6z" />
      </svg>
    );
  }
  // UAV / Counter-UAV / Advanced UAV
  if (baseId === 60000001 || baseId === 60000004 || baseId === 60000018) {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <path d="M8 2L14 7.5 12.2 9 8 6.5 3.8 9 2 7.5 8 2zm0 6.5a2.2 2.2 0 110 4.4 2.2 2.2 0 010-4.4z" />
      </svg>
    );
  }
  // Sentry Gun / SAM Turret
  if (baseId === 60000007 || baseId === 60000014) {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <path d="M4 4h8v3.5H9.5v2.2l3 4.3h-2L8 10.5 5.5 14h-2l3-4.3V7.5H4V4zm8.5 1H15v1.6h-2.5V5z" />
      </svg>
    );
  }
  // Stealth Chopper / Chopper Gunner / VTOL
  if (baseId === 60000008 || baseId === 60000011 || baseId === 60000024) {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <path d="M2 3.5h12V5H8.8v1.5H12l2 2.5-2 2H6L4 9V6.5h3.2V5H2V3.5zm2 8.5h8v1.3H4V12z" />
      </svg>
    );
  }
  // Orbital Laser
  if (baseId === 60000023) {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <path d="M7 1h2v10H7V1zM3 12.5h10V14H3v-1.5zm1.5-2h7l-.8 1.5h-5.4L4.5 10.5z" />
      </svg>
    );
  }
  // Cluster Strike / Napalm
  if (baseId === 60000017 || baseId === 60000020) {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <circle cx="8" cy="4" r="1.7" />
        <circle cx="4.5" cy="9.5" r="1.8" />
        <circle cx="11.5" cy="9.5" r="1.8" />
        <path d="M2 13.2h12v1.3H2z" />
      </svg>
    );
  }
  // Goliath / XS1 Mech
  if (baseId === 60000013) {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <path d="M5 2h6v3h2v5h-2v4H9v-3H7v3H5v-4H3V5h2V2zm1.5 1.5v1.3h3V3.5h-3z" />
      </svg>
    );
  }
  // Default jet / streak chevron
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
      <path d="M8 2l5 4-2 1.5 3 4.5-4-1.2L8 14l-2-3.2L2 12l3-4.5L3 6l5-4z" />
    </svg>
  );
};
