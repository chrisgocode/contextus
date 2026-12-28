import type { Metadata } from "next";
import {
  GuideLink,
  GuidePage,
  GuideSection,
} from "@/app/_components/GuidePage";
import { guideMetadata } from "@/lib/site";

export const metadata: Metadata = guideMetadata({
  path: "/how-to-play",
  title: "How to Play Contexto with Friends: Rules and Tips",
  description:
    "Learn how to play Contexto as a team: create a room, share the code, read the ranks, and use these tips to find the hidden word in fewer guesses.",
});

export default function HowToPlay() {
  return (
    <GuidePage path="/how-to-play" title="How to play Contexto with friends">
      <p>
        Contextus lets a group solve the same Contexto word puzzle together. You
        can start as a guest: one person creates a room and shares its
        six-letter code with everyone else.
      </p>
      <GuideSection title="Start a game">
        <p>
          The host picks a Contexto puzzle. Friends join with the room code,
          then everyone can submit word guesses. The shared guess list updates
          as your team plays.
        </p>
      </GuideSection>
      <GuideSection title="Use the ranks">
        <p>
          Each guess gets a rank based on how close its meaning is to the hidden
          word. Rank 1 is the answer; smaller numbers mean you are getting
          warmer. Compare your closest guesses and try related ideas to narrow
          down the answer.
        </p>
      </GuideSection>
      <GuideSection title="Solve it together">
        <p>
          Anyone in the room can contribute guesses. If your team gets stuck,
          the host can get a hint; other players can request one. Once you solve
          a puzzle, the host can choose another and keep playing.
        </p>
      </GuideSection>
      <GuideSection title="Tips for finding the word faster">
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>
            Open wide. Have each player try a different area, such as an animal,
            a place, a food, a job, and a feeling. The best rank tells you where
            to look next.
          </li>
          <li>
            Follow the lowest number, not the newest guess. If “beach” ranks far
            better than “forest”, stay near the coast.
          </li>
          <li>
            Look at what your two best guesses share. The answer often sits
            between them.
          </li>
          <li>
            Try other kinds of words. When the nouns stall, the answer may be a
            verb or an adjective from the same topic.
          </li>
          <li>
            Don&apos;t spend guesses on plurals. “Dogs” counts as “dog”, and a
            word counts once per game no matter who guesses it.
          </li>
        </ul>
      </GuideSection>
      <GuideSection title="Common questions">
        <h3 className="font-semibold">Do my friends need an account?</h3>
        <p>
          No. Everyone can play as a guest in the browser. Signing in with
          Google keeps your stats and achievements for good; guest progress
          lasts 30 days.
        </p>
        <h3 className="font-semibold">Is there a guess limit?</h3>
        <p>No. Your team can keep guessing until someone finds the word.</p>
        <h3 className="font-semibold">Can we play older puzzles?</h3>
        <p>
          Yes. The host can pick today&apos;s puzzle or any earlier one, back to
          the first Contexto puzzle in September 2022.
        </p>
        <h3 className="font-semibold">What happens if the host leaves?</h3>
        <p>Another player in the room becomes the host and the game goes on.</p>
      </GuideSection>
      <p>
        Choosing a game for a group? See our guide to{" "}
        <GuideLink href="/word-games-with-friends">
          word games to play with friends
        </GuideLink>
        .
      </p>
    </GuidePage>
  );
}
