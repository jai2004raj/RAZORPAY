import React from "react";
import type { PageKey } from "../types";

interface BrandMarkProps {
  className?: string;
  strokeWidth?: number;
}

/**
 * Original RevivePay geometric brand symbol:
 * - Outer 290-degree circular recovery arc + directional arrow (continuous payment recovery)
 * - Inner fintech frame arc + verification checkmark (reliability & settlement trust)
 */
export const BrandMark: React.FC<BrandMarkProps> = ({
  className = "h-5 w-5",
  strokeWidth = 4.2,
}) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Outer circular recovery arc */}
    <path
      d="M49.2 17.8A23 23 0 1 0 54.5 34"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
    />
    {/* Recovery arrow head */}
    <path
      d="M42.5 17.2H51.2V8.5"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Subtle inner fintech ring segment */}
    <circle
      cx="32"
      cy="32"
      r="14.5"
      stroke="currentColor"
      strokeWidth={Math.max(1.8, strokeWidth * 0.45)}
      strokeOpacity="0.45"
    />
    {/* Payment verification checkmark */}
    <path
      d="M24.5 32.8L29.6 38L40.2 26.8"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

interface BrandWatermarkProps {
  activePage?: PageKey;
  variant?: "dashboard" | "auth";
}

/**
 * Responsive, non-interactive background watermark layer.
 * Uses CSS variables (--brand-watermark-color, --brand-watermark-opacity)
 * so light and dark themes remain balanced and readable.
 */
export const BrandWatermark: React.FC<BrandWatermarkProps> = ({
  activePage = "overview",
  variant = "dashboard",
}) => {
  if (variant === "auth") {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none fixed inset-0 overflow-hidden z-0"
        style={{
          color: "var(--brand-watermark-color)",
          opacity: "var(--brand-watermark-opacity)",
        }}
      >
        <BrandMark
          className="absolute -right-12 -bottom-12 w-[300px] h-[300px] sm:w-[380px] sm:h-[380px] lg:w-[440px] lg:h-[440px]"
          strokeWidth={2.8}
        />
      </div>
    );
  }

  // Subtle placement variations by functional section while keeping right-side primary anchor
  const showSecondaryEcho =
    activePage === "overview" ||
    activePage === "analytics" ||
    activePage === "ml" ||
    activePage === "info";

  const primaryPosition =
    activePage === "payments" || activePage === "failed" || activePage === "agent"
      ? "right-4 bottom-12 sm:right-10 sm:bottom-14"
      : activePage === "recovery" || activePage === "notifications"
      ? "right-2 bottom-10 sm:right-8 sm:bottom-12"
      : "right-4 top-24 sm:right-10 sm:top-20";

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none fixed inset-y-0 right-0 left-0 lg:left-64 overflow-hidden z-0"
      style={{
        color: "var(--brand-watermark-color)",
        opacity: "var(--brand-watermark-opacity)",
      }}
    >
      <BrandMark
        className={`absolute ${primaryPosition} w-[280px] h-[280px] sm:w-[350px] sm:h-[350px] xl:w-[440px] xl:h-[440px] transition-all duration-300`}
        strokeWidth={2.6}
      />
      {showSecondaryEcho && (
        <BrandMark
          className="hidden md:block absolute left-8 bottom-16 w-[180px] h-[180px] opacity-55"
          strokeWidth={2.4}
        />
      )}
    </div>
  );
};
