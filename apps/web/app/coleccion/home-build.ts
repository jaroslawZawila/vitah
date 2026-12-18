/** Where the start card's way back to the collection takes its text (collection/build.mjs puts it in the markup). */
export const BACK_TEXT = "%BACK%";

/** One file of a home's tour: its name (by its content) and size in bytes. */
export type HomeAsset = { file: string; size: number };

/**
 * A home's 3D tour as collection/build.mjs splits it (app/coleccion/homes/):
 * the viewer, its data, the textures by pack (`shared` + one per finish
 * style's lighting), and the export's own markup and CSS.
 */
export type HomeBuild = {
  slug: string;
  viewer: HomeAsset;
  /** The walls' outline and where each texture is: `{ walls, tex: { name: [pack, offset, length] } }`. */
  index: HomeAsset;
  meta: HomeAsset;
  geo: HomeAsset;
  packs: Record<string, HomeAsset>;
  styles: string[];
  defaultStyle: string;
  css: string;
  markup: string;
};

/**
 * The data the tour's first view needs (the loader starts them all at once):
 * everything but the other styles' lighting. `style` is the one asked for
 * (`?estilo=`), the default if the home has no such style.
 */
export function firstLoadAssets(home: HomeBuild, style?: string | null): HomeAsset[] {
  const shown = style && home.styles.includes(style) ? style : home.defaultStyle;
  return [home.index, home.meta, home.geo, home.packs.shared, home.packs[shown]].filter((a): a is HomeAsset => !!a);
}

/** What opening the tour downloads before "Entrar": the viewer and its first view's data. */
export function firstLoadBytes(home: HomeBuild): number {
  return [home.viewer, ...firstLoadAssets(home)].reduce((sum, asset) => sum + asset.size, 0);
}
