import profileData from "../content/profile.json" with { type: "json" };

export interface Profile {
  name: string;
  alias: string;
  role: string;
  roleEn: string;
  tagline?: string;
  avatar: string;
  bio: string[];
  /** A row of personal photos under the bio. `alt` describes the picture; `caption` is optional small text under it. */
  photos?: { src: string; alt?: string; caption?: string }[];
  skills: { group: string; items: string[] }[];
  experience: { time: string; title: string; detail: string; logo?: string | string[]; upcoming?: boolean }[];
  contact: { label: string; url: string }[];
  resume: string;
  /** Status bar: availability (e.g. "Open to internships"), city, and an IANA time zone for your local time. */
  status?: { availability?: string; location?: string; timeZone?: string };
  /** The one line on the intro screen's start button. */
  boot: { ready: string };
}

export const profile: Profile = profileData;
