import Image from "next/image";

/** Duducare emblem (ladybug on leaf) from the brand logo. Decorative: the wordmark beside it names the app. */
export function BrandMark({ size }: { size: number }) {
  return (
    <Image
      src="/icons/emblem-256.png"
      alt=""
      width={size}
      height={size}
      loading="eager"
      className="brand-emblem"
    />
  );
}
