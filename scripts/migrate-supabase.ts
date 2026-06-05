import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import type { AppStateData, SystemSettings } from '../src/types';

dotenv.config();

const SUPABASE_URL = process.env.SUPABASE_URL?.trim();
const SUPABASE_KEY = process.env.SUPABASE_KEY?.trim();

if (!SUPABASE_URL || !SUPABASE_KEY) {
  throw new Error('Missing SUPABASE_URL or SUPABASE_KEY in .env. Please add your Supabase service_role key before running the migration.');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
const dbFile = path.join(process.cwd(), 'db.json');

const CREATE_TABLES_SQL = `-- Create these tables in Supabase before running the migration.

CREATE TABLE IF NOT EXISTS public.activities (
  id text PRIMARY KEY,
  title text,
  description text,
  "imageUrl" text,
  category text,
  active boolean,
  "createdAt" timestamptz
);

CREATE TABLE IF NOT EXISTS public.venues (
  id text PRIMARY KEY,
  name text,
  category text,
  address text,
  "imageUrl" text,
  active boolean,
  "createdAt" timestamptz
);

CREATE TABLE IF NOT EXISTS public.requests (
  id text PRIMARY KEY,
  "referenceCode" text,
  name text,
  email text,
  phone text,
  "activityType" text,
  "activityId" text,
  "venueId" text,
  "venueCustom" text,
  notes text,
  "requestedTime" text,
  "approvedTime" text,
  status text,
  "publicToken" text,
  "createdAt" timestamptz,
  "updatedAt" timestamptz,
  "alternativeTime" text,
  "alternativeComment" text
);

CREATE TABLE IF NOT EXISTS public.comments (
  id text PRIMARY KEY,
  "requestId" text,
  "authorType" text,
  message text,
  "createdAt" timestamptz
);

CREATE TABLE IF NOT EXISTS public.trusted_emails (
  id text PRIMARY KEY,
  email text,
  notes text,
  "createdAt" timestamptz
);

CREATE TABLE IF NOT EXISTS public.availability_rules (
  id text PRIMARY KEY,
  "dayOfWeek" text,
  "startTime" text,
  "endTime" text,
  "slotDuration" integer,
  active boolean
);

CREATE TABLE IF NOT EXISTS public.settings (
  id integer PRIMARY KEY,
  "adminPassword" text,
  "slotDuration" text,
  "bufferTime" text,
  "futureWindow" text,
  "currentlyIn" text,
  "profilePhoto" text
);
`;

function loadLocalDb(): AppStateData {
  if (!fs.existsSync(dbFile)) {
    throw new Error(`Local DB file not found at ${dbFile}`);
  }

  const raw = fs.readFileSync(dbFile, 'utf-8');
  return JSON.parse(raw) as AppStateData;
}

async function tableExists(table: string): Promise<boolean> {
  const { error } = await supabase.from(table).select('id').limit(1);

  if (!error) {
    return true;
  }

  const missingTableMessage = error.message.toLowerCase().includes('could not find the table');
  if (missingTableMessage) {
    return false;
  }

  throw new Error(`Failed to check table existence for ${table}: ${error.message}`);
}

function showCreateTablesInstructions() {
  console.error('\nSupabase migration requires the target tables to exist. Run this SQL in the Supabase SQL editor:');
  console.error(CREATE_TABLES_SQL);
}

async function upsertRows<T>(table: string, rows: T[], onConflict: string | string[]) {
  if (!rows || rows.length === 0) {
    console.log(`Skipping ${table}: no rows found.`);
    return;
  }

  const { error } = await supabase.from(table).upsert(rows, { onConflict });
  if (error) {
    throw new Error(`Supabase upsert failed for ${table}: ${error.message}`);
  }

  console.log(`✅ Upserted ${rows.length} rows into ${table}`);
}

async function upsertSettings(table: string, settings: SystemSettings) {
  const settingsRow = { id: 1, ...settings };
  const { error } = await supabase.from(table).upsert([settingsRow], { onConflict: 'id' });
  if (error) {
    throw new Error(`Supabase upsert failed for ${table}: ${error.message}`);
  }
  console.log(`✅ Upserted settings into ${table}`);
}

async function migrate() {
  console.log('Starting Supabase migration from local db.json...');

  const appState = loadLocalDb();

  const requiredTables = [
    'activities',
    'venues',
    'requests',
    'comments',
    'trusted_emails',
    'availability_rules',
    'settings'
  ];

  for (const table of requiredTables) {
    const exists = await tableExists(table);
    if (!exists) {
      console.error(`Missing table: public.${table}`);
      showCreateTablesInstructions();
      throw new Error('Supabase migration cannot continue until the required tables exist.');
    }
  }

  await upsertRows('activities', appState.activities, 'id');
  await upsertRows('venues', appState.venues, 'id');
  await upsertRows('requests', appState.requests, 'id');
  await upsertRows('comments', appState.comments, 'id');
  await upsertRows('trusted_emails', appState.trustedEmails, 'id');
  await upsertRows('availability_rules', appState.availabilityRules, 'id');
  await upsertSettings('settings', appState.settings);

  console.log('Supabase migration completed successfully.');
}

migrate().catch((error) => {
  console.error('Migration failed:', error.message || error);
  process.exit(1);
});
