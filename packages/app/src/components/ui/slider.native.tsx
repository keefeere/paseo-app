import { useCallback, useEffect, useMemo, useRef } from "react";
import { View, type LayoutChangeEvent, type AccessibilityActionEvent } from "react-native";
import { Gesture, GestureDetector, type GestureType } from "react-native-gesture-handler";
import { StyleSheet } from "react-native-unistyles";
import { useContentDrag } from "./content-drag";
import type { SliderProps } from "./slider-types";

// Activate horizontal scrubbing well before a parent ScrollView's vertical pan threshold (~10pt),
// while letting clear vertical scrolls pass through without moving the slider.
const SLIDER_PAN_ACTIVE_OFFSET_X = 4;
const SLIDER_PAN_FAIL_OFFSET_Y = 12;
const SLIDER_TAP_MAX_DISTANCE = 10;

export function resolveSliderValueFromX(
  x: number,
  trackWidth: number,
  minimumValue: number,
  maximumValue: number,
  step = 1,
): number {
  const safeWidth = Math.max(1, trackWidth);
  const raw = minimumValue + (x / safeWidth) * (maximumValue - minimumValue);
  return Math.max(
    minimumValue,
    Math.min(maximumValue, minimumValue + Math.round((raw - minimumValue) / step) * step),
  );
}

export function Slider(props: SliderProps) {
  const current = useRef(props);
  current.current = props;
  const width = useRef(1);
  const latestValue = useRef(props.value);
  const isDragging = useRef(false);
  if (!isDragging.current) {
    latestValue.current = props.value;
  }

  const contentDrag = useContentDrag();
  const { attach: attachContentDrag, setActive: setContentDragActive } = contentDrag;
  const panGestureRef = useRef<GestureType | undefined>(undefined);

  useEffect(() => attachContentDrag?.(panGestureRef), [attachContentDrag]);
  useEffect(
    () => () => {
      if (isDragging.current) {
        isDragging.current = false;
        setContentDragActive(false);
      }
    },
    [setContentDragActive],
  );

  const setPosition = useCallback((x: number) => {
    const p = current.current;
    const value = resolveSliderValueFromX(
      x,
      width.current,
      p.minimumValue,
      p.maximumValue,
      p.step ?? 1,
    );
    latestValue.current = value;
    p.onValueChange(value);
    return value;
  }, []);

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .withRef(panGestureRef)
      .activeOffsetX([-SLIDER_PAN_ACTIVE_OFFSET_X, SLIDER_PAN_ACTIVE_OFFSET_X])
      .failOffsetY([-SLIDER_PAN_FAIL_OFFSET_Y, SLIDER_PAN_FAIL_OFFSET_Y])
      .runOnJS(true)
      .onStart((event) => {
        isDragging.current = true;
        setContentDragActive(true);
        setPosition(event.x);
      })
      .onUpdate((event) => {
        setPosition(event.x);
      })
      .onFinalize(() => {
        if (!isDragging.current) return;
        isDragging.current = false;
        setContentDragActive(false);
        current.current.onSlidingComplete(latestValue.current);
      });

    const tap = Gesture.Tap()
      .maxDistance(SLIDER_TAP_MAX_DISTANCE)
      .runOnJS(true)
      .onEnd((event, success) => {
        if (!success) return;
        const value = setPosition(event.x);
        current.current.onSlidingComplete(value);
      });

    return Gesture.Exclusive(pan, tap);
  }, [setContentDragActive, setPosition]);

  const span = props.maximumValue - props.minimumValue;
  const percent = span > 0 ? ((props.value - props.minimumValue) / span) * 100 : 0;
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    width.current = Math.max(1, event.nativeEvent.layout.width);
  }, []);
  const accessibilityValue = useMemo(
    () => ({
      min: props.minimumValue,
      max: props.maximumValue,
      now: props.value,
      text: `${props.value}%`,
    }),
    [props.minimumValue, props.maximumValue, props.value],
  );
  const adjust = useCallback((event: AccessibilityActionEvent) => {
    const p = current.current;
    const value = Math.max(
      p.minimumValue,
      Math.min(
        p.maximumValue,
        p.value + (event.nativeEvent.actionName === "increment" ? 1 : -1) * (p.step ?? 1),
      ),
    );
    p.onValueChange(value);
    p.onSlidingComplete(value);
  }, []);
  return (
    <GestureDetector gesture={gesture}>
      <View
        style={styles.control}
        onLayout={onLayout}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={props.accessibilityLabel}
        accessibilityValue={accessibilityValue}
        accessibilityActions={ACTIONS}
        onAccessibilityAction={adjust}
      >
        <View pointerEvents="none" style={styles.track} />
        <View pointerEvents="none" style={[styles.thumb, { left: `${percent}%` }]} />
      </View>
    </GestureDetector>
  );
}
const ACTIONS = [{ name: "increment" }, { name: "decrement" }];
const styles = StyleSheet.create((theme) => ({
  control: { width: "100%", height: 44, justifyContent: "center" },
  track: { height: 4, backgroundColor: theme.colors.border, borderRadius: 2 },
  thumb: {
    position: "absolute",
    width: 20,
    height: 20,
    marginLeft: -10,
    borderRadius: 10,
    backgroundColor: theme.colors.accentBright,
  },
}));
