import { PointerActivationConstraints, PointerSensor } from "@dnd-kit/dom";

/**
 * How a drag starts. A mouse, or a finger on something that is only for
 * dragging (`instant`), picks it up as soon as it moves, so a tap stays a tap.
 * A finger on something inside a page that scrolls has to rest on it first.
 * There is no keyboard sensor: every drag has a key or a button that does the
 * same, and the sensor would take Enter and Space from them.
 */
export const DRAG_SENSORS = [
  PointerSensor.configure({
    activationConstraints: (event, source) => (event.pointerType === "touch" && !source.data.instant
      ? [new PointerActivationConstraints.Delay({ value: 180, tolerance: 8 })]
      : [new PointerActivationConstraints.Distance({ value: 5 })]),
    preventActivation: () => false,
  }),
];
