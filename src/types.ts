/** One colour of a piece. `front` and `back` are picture URLs; `back` may be empty. */
export type Variant = { name: string; wall: string; front: string; back: string };

export type Product = {
  id: string;
  name: string;
  headline: string;
  desc: string;
  price: string;
  sizes: string[];
  link: string;
  visible: boolean;
  variants: Variant[];
};

export type Session = { authed: boolean; needsSetup: boolean; canSetup: boolean };
