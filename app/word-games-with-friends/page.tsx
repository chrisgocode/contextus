import type { Metadata } from "next";
import {
  GuideLink,
  GuidePage,
  GuideSection,
} from "@/app/_components/GuidePage";
import { guideMetadata } from "@/lib/site";

export const metadata: Metadata = guideMetadata({
  path: "/word-games-with-friends",
  title: "Multiplayer Word Games to Play with Friends Online",
  description:
    "Pick an online word game for two players, a couple, or a whole group: co-op or competitive, on a call or apart, with ways to play each one.",
});

export default function WordGamesWithFriends() {
  return (
    <GuidePage
      path="/word-games-with-friends"
      title="Multiplayer word games to play with friends online"
    >
      <p>
        The right word game depends on how many of you there are and whether you
        want to work together or compete. Here is what suits each group. We make
        Contextus, so we say where another game fits better.
      </p>
      <GuideSection title="Two players or a couple: play co-op">
        <p>
          With two people, a competitive game can turn one-sided quickly. In a
          co-op game you share the win.
        </p>
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>
            <strong>Contextus.</strong> You both guess at one hidden Contexto
            word and see each other&apos;s guesses ranked by meaning. One of you
            notices a link the other missed, which is most of the fun.
          </li>
          <li>
            <strong>Codenames Duet.</strong> The two-player co-op version of
            Codenames, where you give each other one-word clues. Choose it if
            you would rather think up clues than guesses. You can play it at{" "}
            <GuideLink href="https://codenames.game">codenames.game</GuideLink>.
          </li>
        </ul>
      </GuideSection>
      <GuideSection title="Four or more: teams or one big team">
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>
            <strong>Codenames</strong> splits you into two teams, each with a
            clue-giver. It needs at least four people and suits a group that
            likes rivalry.
          </li>
          <li>
            <strong>Contextus</strong> keeps everyone on the same team. Nobody
            waits for a turn, and people can join partway through because the
            whole guess list is there to read.
          </li>
        </ul>
      </GuideSection>
      <GuideSection title="On a call, or long distance">
        <p>
          Guessing out loud is half the game, so start a voice or video call and
          open the room on your own devices. Nobody has to share a screen, since
          every guess shows up for everyone. If you can&apos;t all talk, a group
          chat next to the game works too.
        </p>
      </GuideSection>
      <GuideSection title="Make it a daily habit">
        <p>
          Contexto has a new puzzle every day, which makes it an easy ritual for
          a couple, a family, or a team at work. Missed a day? The host can pick
          any past puzzle and catch the group up.
        </p>
      </GuideSection>
      <GuideSection title="Three ways to play a Contextus room">
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>
            <strong>Open table.</strong> Everyone guesses whenever they like.
            Good for a first game.
          </li>
          <li>
            <strong>Take turns.</strong> Agree on an order and explain each
            guess before you send it. Good for two players.
          </li>
          <li>
            <strong>Two rooms, one puzzle.</strong> Split into teams, open a
            room each, pick the same puzzle, and see who solves it in fewer
            guesses.
          </li>
        </ul>
      </GuideSection>
      <p>
        New to the rules? Read{" "}
        <GuideLink href="/how-to-play">how to play</GuideLink>. Playing alone
        today? Try these{" "}
        <GuideLink href="/games-like-contexto">games like Contexto</GuideLink>.
      </p>
    </GuidePage>
  );
}
