import { useWindowDimensions } from "react-native";

export function useIsTablet() {
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  const isTablet = width >= 700;
  return { isTablet, isLandscape, width, height };
}
