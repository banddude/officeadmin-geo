// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GeoOperationsMapProps } from "@officeadmin-geo/geo-map";

const capturedProps: GeoOperationsMapProps[] = [];

vi.mock("@officeadmin-geo/geo-map", async () => {
  const actual = await vi.importActual<typeof import("@officeadmin-geo/geo-map")>(
    "@officeadmin-geo/geo-map",
  );
  return {
    ...actual,
    GeoOperationsMap: (props: GeoOperationsMapProps) => {
      capturedProps.push(props);
      return (
        <div
          data-testid="mock-map"
          data-view-mode={props.viewMode}
          data-visual-theme={props.visualTheme}
          data-selected-site={props.selectedSiteId ?? ""}
          data-selected-tech={props.selectedTechnicianId ?? ""}
        >
          <button
            type="button"
            data-testid="map-select-dtla"
            onClick={() => props.onSiteSelected?.("site-dtla")}
          >
            Select DTLA
          </button>
          <button
            type="button"
            data-testid="map-select-tech-2"
            onClick={() => props.onTechnicianSelected?.("tech-2")}
          >
            Select Tech 2
          </button>
        </div>
      );
    },
  };
});

import { App, TOKEN_STORAGE_KEY } from "./App";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function findButton(container: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === text,
  );
  if (!button) {
    throw new Error(`Button "${text}" not found`);
  }
  return button;
}

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Demo App browser interactions", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    capturedProps.length = 0;
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("validates and persists a Mapbox public token before opening the map", () => {
    act(() => {
      root.render(<App />);
    });

    const input = container.querySelector("input") as HTMLInputElement;
    const submitButton = findButton(container, "Open map");
    expect(submitButton.disabled).toBe(true);

    act(() => {
      setInputValue(input, "sk.not-a-public-token");
    });
    expect(submitButton.disabled).toBe(true);

    act(() => {
      setInputValue(input, "pk.test-token-123");
    });
    expect(submitButton.disabled).toBe(false);

    act(() => {
      const form = container.querySelector("form")!;
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(window.localStorage.getItem(TOKEN_STORAGE_KEY)).toBe("pk.test-token-123");
    expect(container.querySelector("h1")?.textContent).toBe("Los Angeles operations");
    expect(capturedProps.at(-1)?.mapboxAccessToken).toBe("pk.test-token-123");
  });

  it("handles camera shortcuts, map selection callbacks, and clearing selection", () => {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, "pk.test-token");
    act(() => {
      root.render(<App />);
    });

    expect(container.querySelector(".floating-panel h2")?.textContent).toBe("Click a job or tech");

    act(() => {
      findButton(container, "Job view").click();
    });
    expect(container.querySelector(".floating-panel h2")?.textContent).toBe("Silver Lake TI");
    expect(capturedProps.at(-1)?.selectedSiteId).toBe("site-silver-lake");
    expect(capturedProps.at(-1)?.selectedTechnicianId).toBeUndefined();

    act(() => {
      findButton(container, "Follow tech").click();
    });
    expect(container.querySelector(".floating-panel h2")?.textContent).toBe("Tech 1");
    expect(capturedProps.at(-1)?.selectedSiteId).toBeUndefined();
    expect(capturedProps.at(-1)?.selectedTechnicianId).toBe("tech-1");

    act(() => {
      (container.querySelector('[data-testid="map-select-dtla"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector(".floating-panel h2")?.textContent).toBe("DTLA Service");
    expect(capturedProps.at(-1)?.selectedSiteId).toBe("site-dtla");
    expect(capturedProps.at(-1)?.selectedTechnicianId).toBeUndefined();

    act(() => {
      (container.querySelector('[data-testid="map-select-tech-2"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector(".floating-panel h2")?.textContent).toBe("Tech 2");
    expect(capturedProps.at(-1)?.selectedTechnicianId).toBe("tech-2");

    act(() => {
      findButton(container, "Clear selection").click();
    });
    expect(container.querySelector(".floating-panel h2")?.textContent).toBe("Click a job or tech");
    expect(capturedProps.at(-1)?.selectedSiteId).toBeUndefined();
    expect(capturedProps.at(-1)?.selectedTechnicianId).toBeUndefined();
  });

  it("toggles 2D/3D view mode, visual theme, and layer visibility controls", () => {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, "pk.test-token");
    act(() => {
      root.render(<App />);
    });

    expect(capturedProps.at(-1)?.viewMode).toBe("3d");
    expect(capturedProps.at(-1)?.visualTheme).toBe("faded");
    expect(capturedProps.at(-1)?.layerVisibility).toEqual({
      sites: true,
      technicians: true,
      routes: true,
      labels: true,
    });

    act(() => {
      findButton(container, "3D").click();
    });
    expect(capturedProps.at(-1)?.viewMode).toBe("2d");
    expect(findButton(container, "2D").classList.contains("is-active")).toBe(false);

    act(() => {
      findButton(container, "Natural").click();
    });
    expect(capturedProps.at(-1)?.visualTheme).toBe("monochrome");
    expect(findButton(container, "Clean").classList.contains("is-active")).toBe(true);

    act(() => {
      findButton(container, "Jobs").click();
      findButton(container, "Routes").click();
    });
    expect(findButton(container, "Jobs").getAttribute("aria-pressed")).toBe("false");
    expect(findButton(container, "Routes").getAttribute("aria-pressed")).toBe("false");
    expect(findButton(container, "Techs").getAttribute("aria-pressed")).toBe("true");
    expect(capturedProps.at(-1)?.layerVisibility).toEqual({
      sites: false,
      technicians: true,
      routes: false,
      labels: true,
    });
  });

  it("supports iPhone and iPad responsive viewports and touch-safe CSS rules", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const css = fs.readFileSync(path.resolve(__dirname, "./styles.css"), "utf8");
    expect(css).toContain("@media (max-width: 640px)");
    expect(css).toContain("@media (min-width: 641px) and (max-width: 1024px)");
    expect(css).toContain("env(safe-area-inset-bottom");
    expect(css).toContain("min-height: 44px");

    window.localStorage.setItem(TOKEN_STORAGE_KEY, "pk.test-token");
    for (const [w, h] of [[390, 844], [820, 1180]]) {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: w });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: h });
      window.dispatchEvent(new Event("resize"));
      act(() => {
        root.render(<App />);
      });
      expect(container.querySelector(".demo-nav")).not.toBeNull();
      expect(container.querySelector(".floating-panel")).not.toBeNull();
      expect(findButton(container, "3D")).not.toBeNull();
      expect(findButton(container, "Jobs")).not.toBeNull();
    }
  });
});
