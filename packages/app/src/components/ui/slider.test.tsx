/**
 * @vitest-environment jsdom
 */
import React, { act, type ReactNode } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withContentDrag } from "./content-drag";

type HandlerFn = (...args: unknown[]) => void;

interface RecordedGesture {
  kind: "pan" | "tap";
  config: Record<string, unknown>;
  handlers: Record<string, HandlerFn>;
  ref?: { current: unknown };
}

const gestureState = vi.hoisted(() => ({
  pan: null as RecordedGesture | null,
  tap: null as RecordedGesture | null,
  exclusiveArgs: [] as unknown[],
  onLayout: null as ((event: { nativeEvent: { layout: { width: number } } }) => void) | null,
}));

vi.mock("react-native-gesture-handler", () => {
  const makeBuilder = (kind: "pan" | "tap") => {
    const recorded: RecordedGesture = { kind, config: {}, handlers: {} };
    if (kind === "pan") gestureState.pan = recorded;
    else gestureState.tap = recorded;

    const builder = {
      withRef(ref: { current: unknown }) {
        recorded.ref = ref;
        ref.current = builder;
        return builder;
      },
      activeOffsetX(offsets: [number, number]) {
        recorded.config.activeOffsetX = offsets;
        return builder;
      },
      failOffsetY(offsets: [number, number]) {
        recorded.config.failOffsetY = offsets;
        return builder;
      },
      maxDistance(distance: number) {
        recorded.config.maxDistance = distance;
        return builder;
      },
      runOnJS(enabled: boolean) {
        recorded.config.runOnJS = enabled;
        return builder;
      },
      onStart(fn: HandlerFn) {
        recorded.handlers.onStart = fn;
        return builder;
      },
      onUpdate(fn: HandlerFn) {
        recorded.handlers.onUpdate = fn;
        return builder;
      },
      onEnd(fn: HandlerFn) {
        recorded.handlers.onEnd = fn;
        return builder;
      },
      onFinalize(fn: HandlerFn) {
        recorded.handlers.onFinalize = fn;
        return builder;
      },
    };
    return builder;
  };

  return {
    Gesture: {
      Pan: () => makeBuilder("pan"),
      Tap: () => makeBuilder("tap"),
      Exclusive: (...gestures: unknown[]) => {
        gestureState.exclusiveArgs = gestures;
        return { kind: "exclusive", gestures };
      },
    },
    GestureDetector: ({
      children,
    }: {
      gesture: unknown;
      children: React.ReactElement<{
        onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
      }>;
    }) => {
      gestureState.onLayout = children?.props?.onLayout ?? null;
      return children;
    },
  };
});

import { Slider, resolveSliderValueFromX } from "./slider.native";

interface FakeScrollProps {
  scrollEnabled?: boolean;
  children?: ReactNode;
}

function FakeScroll({ scrollEnabled, children }: FakeScrollProps) {
  return (
    <div data-testid="scroll-host" data-scroll-enabled={String(scrollEnabled)}>
      {children}
    </div>
  );
}

const attachMock = vi.fn();
const detachMock = vi.fn();
const stableAttach = (gestureRef: { current: unknown }) => {
  attachMock(gestureRef);
  return detachMock;
};
const HostScroll = withContentDrag<FakeScrollProps, unknown>(FakeScroll, () => stableAttach);

describe("resolveSliderValueFromX", () => {
  it("maps x coordinates into clamped, stepped values", () => {
    expect(resolveSliderValueFromX(0, 200, 0, 125, 1)).toBe(0);
    expect(resolveSliderValueFromX(200, 200, 0, 125, 1)).toBe(125);
    expect(resolveSliderValueFromX(100, 200, 0, 125, 5)).toBe(65);
    expect(resolveSliderValueFromX(-50, 200, 50, 125, 1)).toBe(50);
    expect(resolveSliderValueFromX(400, 200, 50, 125, 1)).toBe(125);
  });
});

describe("Slider native gesture coordination", () => {
  beforeEach(() => {
    vi.stubGlobal("React", React);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    gestureState.pan = null;
    gestureState.tap = null;
    gestureState.exclusiveArgs = [];
    gestureState.onLayout = null;
    attachMock.mockClear();
    detachMock.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function renderInScroll(
    overrides: Partial<{
      value: number;
      minimumValue: number;
      maximumValue: number;
      step: number;
      onValueChange: (value: number) => void;
      onSlidingComplete: (value: number) => void;
    }> = {},
  ) {
    const onValueChange = overrides.onValueChange ?? vi.fn();
    const onSlidingComplete = overrides.onSlidingComplete ?? vi.fn();
    const result = render(
      <HostScroll>
        <Slider
          value={overrides.value ?? 50}
          minimumValue={overrides.minimumValue ?? 0}
          maximumValue={overrides.maximumValue ?? 100}
          step={overrides.step ?? 1}
          accessibilityLabel="Sidebar airiness"
          onValueChange={onValueChange}
          onSlidingComplete={onSlidingComplete}
        />
      </HostScroll>,
    );
    act(() => {
      gestureState.onLayout?.({ nativeEvent: { layout: { width: 200 } } });
    });
    return {
      ...result,
      onValueChange,
      onSlidingComplete,
      scrollHost: () => result.getByTestId("scroll-host"),
    };
  }

  it("configures horizontal pan with vertical scroll failover and composes exclusively with tap", () => {
    renderInScroll();
    expect(gestureState.pan?.config.activeOffsetX).toEqual([-4, 4]);
    expect(gestureState.pan?.config.failOffsetY).toEqual([-12, 12]);
    expect(gestureState.pan?.config.runOnJS).toBe(true);
    expect(gestureState.tap?.config.maxDistance).toBe(10);
    expect(gestureState.tap?.config.runOnJS).toBe(true);
    expect(gestureState.exclusiveArgs).toHaveLength(2);
    expect(attachMock).toHaveBeenCalledTimes(1);
    expect(attachMock).toHaveBeenCalledWith(gestureState.pan?.ref);
  });

  it("locks the parent scroll view during horizontal drag and commits on finalize", () => {
    const { onValueChange, onSlidingComplete, scrollHost } = renderInScroll();
    expect(scrollHost().dataset.scrollEnabled).toBe("true");

    act(() => {
      gestureState.pan?.handlers.onStart?.({ x: 80 });
    });
    expect(scrollHost().dataset.scrollEnabled).toBe("false");
    expect(onValueChange).toHaveBeenLastCalledWith(40);

    act(() => {
      gestureState.pan?.handlers.onUpdate?.({ x: 150 });
    });
    expect(scrollHost().dataset.scrollEnabled).toBe("false");
    expect(onValueChange).toHaveBeenLastCalledWith(75);
    expect(onSlidingComplete).not.toHaveBeenCalled();

    act(() => {
      gestureState.pan?.handlers.onFinalize?.({}, true);
    });
    expect(scrollHost().dataset.scrollEnabled).toBe("true");
    expect(onSlidingComplete).toHaveBeenCalledTimes(1);
    expect(onSlidingComplete).toHaveBeenCalledWith(75);
  });

  it("ignores a failed vertical scroll gesture without locking scroll or mutating the slider", () => {
    const { onValueChange, onSlidingComplete, scrollHost } = renderInScroll();
    expect(scrollHost().dataset.scrollEnabled).toBe("true");

    act(() => {
      gestureState.pan?.handlers.onFinalize?.({}, false);
      gestureState.tap?.handlers.onEnd?.({ x: 180 }, false);
    });

    expect(scrollHost().dataset.scrollEnabled).toBe("true");
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onSlidingComplete).not.toHaveBeenCalled();
  });

  it("supports tapping the track to jump and commit without locking scroll", () => {
    const { onValueChange, onSlidingComplete, scrollHost } = renderInScroll();

    act(() => {
      gestureState.tap?.handlers.onEnd?.({ x: 120 }, true);
    });

    expect(scrollHost().dataset.scrollEnabled).toBe("true");
    expect(onValueChange).toHaveBeenCalledWith(60);
    expect(onSlidingComplete).toHaveBeenCalledWith(60);
  });

  it("releases the scroll lock and detaches its gesture if unmounted mid-drag", () => {
    const onValueChange = vi.fn();
    const onSlidingComplete = vi.fn();
    const { rerender, getByTestId } = render(
      <HostScroll>
        <Slider
          value={50}
          minimumValue={0}
          maximumValue={100}
          accessibilityLabel="Sidebar airiness"
          onValueChange={onValueChange}
          onSlidingComplete={onSlidingComplete}
        />
      </HostScroll>,
    );
    act(() => {
      gestureState.onLayout?.({ nativeEvent: { layout: { width: 200 } } });
    });

    act(() => {
      gestureState.pan?.handlers.onStart?.({ x: 100 });
    });
    expect(getByTestId("scroll-host").dataset.scrollEnabled).toBe("false");

    rerender(<HostScroll>{null}</HostScroll>);
    expect(getByTestId("scroll-host").dataset.scrollEnabled).toBe("true");
    expect(detachMock).toHaveBeenCalledTimes(1);
  });
});
