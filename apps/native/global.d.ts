declare module "*.css";

declare module "*.png" {
  const asset: number;
  export default asset;
}

declare module "*.webp" {
  const asset: number;
  export default asset;
}

/** A Metro asset (metro.config.js), for expo-asset's `Asset.fromModule`. */
declare module "*.bin" {
  const asset: number;
  export default asset;
}
