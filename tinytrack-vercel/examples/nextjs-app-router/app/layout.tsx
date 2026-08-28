import { headers } from 'next/headers';
import { readEnv, resolveConfig, scriptTagProps } from '@tinytrack/vercel';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
	// Server component: process.env is real here, so readEnv() sees the value.
	const cfg = resolveConfig(readEnv(), (await headers()).get('host') ?? undefined);

	return (
		<html lang="en">
			<head>
				<script {...scriptTagProps(cfg)} />
			</head>
			<body>{children}</body>
		</html>
	);
}
