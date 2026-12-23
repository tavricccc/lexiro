import { useWindowDimensions } from "react-native";

/** From here up (every iPad) the question sits beside its answers. */
const SPLIT_MIN_WIDTH = 700;

export const useWide = () => useWindowDimensions().width >= SPLIT_MIN_WIDTH;
