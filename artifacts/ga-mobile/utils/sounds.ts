import { Audio } from "expo-av";

export async function playErrorSound(): Promise<void> {
  try {
    const { sound } = await Audio.Sound.createAsync(
      require("../assets/error_beep.wav")
    );
    await sound.playAsync();
    sound.setOnPlaybackStatusUpdate((status) => {
      if (status.isLoaded && status.didJustFinish) {
        sound.unloadAsync();
      }
    });
  } catch {}
}

export async function playSuccessSound(): Promise<void> {
  try {
    const { sound } = await Audio.Sound.createAsync(
      require("../assets/success_beep.wav")
    );
    await sound.playAsync();
    sound.setOnPlaybackStatusUpdate((status) => {
      if (status.isLoaded && status.didJustFinish) {
        sound.unloadAsync();
      }
    });
  } catch {}
}
