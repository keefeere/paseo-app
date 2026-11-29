/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Component-level proof of the touch geometry the sidebar rows resolve on a
// compact viewport: the row's minHeight comes from the theme touch token, never
// from a static density literal, so the iPhone row renders at the theme's touch size.

function setViewportWidth(width: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
}

function stubCoarsePointer(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: matches && query === "(pointer: coarse)",
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }),
  });
}

async function renderHeader(width: number, touchPrimary: boolean) {
  vi.resetModules();
  setViewportWidth(width);
  stubCoarsePointer(touchPrimary);
  const { SidebarSectionHeader } = await import("./sidebar/sidebar-section-header");
  return render(<SidebarSectionHeader title="Pinned" testID="section-header" />);
}

describe("SidebarSectionHeader geometry", () => {
  beforeEach(() => vi.stubGlobal("React", React));

  afterEach(() => {
    vi.unstubAllGlobals();
    setViewportWidth(1024);
  });

  it("renders the touch row on an iPhone viewport", async () => {
    const { container } = await renderHeader(390, false);
    const header = container.querySelector('[data-testid="section-header"]');
    // The title renders as a Text inside the header; the header View is the row.
    const row = header?.parentElement;
    expect(row).not.toBeNull();
    expect((row as HTMLElement).style.minHeight).toBe("44px");
  });

  it("renders the touch row on a wide iPad with a coarse primary pointer", async () => {
    const { container } = await renderHeader(1024, true);
    const header = container.querySelector('[data-testid="section-header"]');
    const row = header?.parentElement;
    expect((row as HTMLElement).style.minHeight).toBe("44px");
  });

  it("renders the pointer row on a wide desktop", async () => {
    const { container } = await renderHeader(1024, false);
    const header = container.querySelector('[data-testid="section-header"]');
    const row = header?.parentElement;
    expect((row as HTMLElement).style.minHeight).toBe("24px");
  });
});
