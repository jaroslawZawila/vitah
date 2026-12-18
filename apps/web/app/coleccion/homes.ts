import type messages from "../../messages/es.json";
import type { HomeBuild } from "./home-build";
import viviendaUnifamiliar from "./homes/vivienda-unifamiliar";

/** A home's text in the messages (`collection.homes.<key>`): one missing fails the type check. */
type HomeKey = keyof (typeof messages)["collection"]["homes"];

/**
 * The collection's homes, in the order /coleccion lists them. Each one's
 * name, description and facts are `collection.homes.<key>` in the messages;
 * its tour is built by collection/build.mjs (collection/README.md).
 */
export const HOMES: readonly { key: HomeKey; build: HomeBuild }[] = [{ key: "unifamiliar", build: viviendaUnifamiliar }];

export function findHome(slug: string) {
  return HOMES.find((home) => home.build.slug === slug) ?? null;
}
