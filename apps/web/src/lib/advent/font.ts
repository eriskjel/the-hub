import { Playfair_Display } from "next/font/google";

export const adventDisplay = Playfair_Display({
    subsets: ["latin"],
    weight: ["400", "700", "900"],
    style: ["normal", "italic"],
    variable: "--font-advent",
});
