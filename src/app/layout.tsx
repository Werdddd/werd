import type { Metadata } from "next";
import { Barlow, Barlow_Condensed } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { MotionRoot } from "@/components/MotionRoot";
import { CursorGlow } from "@/components/CursorGlow";
import "./globals.css";

const barlow = Barlow({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

const barlowCondensed = Barlow_Condensed({
  variable: "--font-heading",
  subsets: ["latin"],
  weight: ["600"],
});

export const metadata: Metadata = {
  title: "Andrew Emmanuel Robles — Software Engineer & UI/UX Designer",
  description:
    "Portfolio of Andrew Emmanuel Robles: software engineer and UI/UX designer building considered, precise interfaces and the systems underneath them.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="light"
      suppressHydrationWarning
      className={`${barlow.variable} ${barlowCondensed.variable}`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("theme");var n=new Date(),m=n.getMonth(),s=m===11||(m===0&&n.getDate()<=6);if(t==="xmas"&&!s)t=null;if(!t&&s)t="xmas";var d=t==="dark"||t==="doom"||t==="xmas"?t:"light";document.documentElement.setAttribute("data-theme",d)}catch(e){}})()`,
          }}
        />
      </head>
      <body>
        <noscript>
          <style>{`.reveal,.reveal *{opacity:1!important;transform:none!important}`}</style>
        </noscript>
        <CursorGlow />
        <MotionRoot>
          <div className="page-shell">{children}</div>
        </MotionRoot>
        <Analytics />
      </body>
    </html>
  );
}
