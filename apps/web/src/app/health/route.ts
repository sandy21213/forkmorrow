import { app } from '@forkmorrow/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = (req: Request) => app.fetch(req);
