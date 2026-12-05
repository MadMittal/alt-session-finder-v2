import './globals.css';

export const metadata = {
  title: "Alt Session Finder — Masters' Union",
  description: 'Timetable navigator, clash resolver, and Zoom session finder for Masters\' Union.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
