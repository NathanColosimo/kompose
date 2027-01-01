declare module "*.css";

declare module "*.webp" {
  const asset: number;
  export default asset;
}

declare module "*.png" {
  const asset: number;
  export default asset;
}

/** An Android drawing. Bun's types have "*.xml", which the longer name wins over. */
declare module "@/assets/icons/*.xml" {
  const asset: number;
  export default asset;
}

/** A Metro asset (metro.config.js), for expo-asset's `Asset.fromModule`. */
declare module "*.bin" {
  const asset: number;
  export default asset;
}
