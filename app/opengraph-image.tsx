import { ImageResponse } from "next/og";
import { openGraphImage } from "@/lib/site";

export const alt = openGraphImage.alt;
export const size = {
  width: openGraphImage.width,
  height: openGraphImage.height,
};
export const contentType = "image/png";

// Sample guesses, drawn like the room's guess list.
const guesses = [
  { word: "wave", rank: 3, width: "96%", color: "#4caf79" },
  { word: "beach", rank: 48, width: "78%", color: "#4caf79" },
  { word: "river", rank: 412, width: "46%", color: "#e8b840" },
  { word: "chair", rank: 6120, width: "8%", color: "#dc466e" },
];

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 72px",
        background: "#18181b",
        color: "#fafafa",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", width: 540 }}>
        <div style={{ display: "flex", fontSize: 36, color: "#a1a1aa" }}>
          Contextus
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 16,
            fontSize: 76,
            lineHeight: 1.1,
            letterSpacing: -2,
          }}
        >
          Play Contexto with friends
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 28,
            fontSize: 32,
            lineHeight: 1.4,
            color: "#d4d4d8",
          }}
        >
          Share a room code and find the hidden word together. Free, no account
          needed.
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", width: 440 }}>
        {guesses.map(({ word, rank, width, color }) => (
          <div
            key={word}
            style={{
              display: "flex",
              position: "relative",
              height: 84,
              marginTop: 9,
              marginBottom: 9,
              borderRadius: 10,
              overflow: "hidden",
              background: "#27272a",
            }}
          >
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width,
                height: 84,
                background: color,
              }}
            />
            <div
              style={{
                display: "flex",
                width: "100%",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "0 24px",
                fontSize: 36,
              }}
            >
              <span>{word}</span>
              <span>{rank}</span>
            </div>
          </div>
        ))}
      </div>
    </div>,
    size,
  );
}
