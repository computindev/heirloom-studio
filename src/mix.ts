// dB of attenuation on the music bed only while the original track is audible.
export const attenuation = (db = 14) => 10 ** (-db / 20);
