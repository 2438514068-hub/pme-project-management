import { defineConfig } from '@playwright/test';
import development from './playwright.config';
// Run against an already-deployed test instance; never start a Vite server.
export default defineConfig({ ...development, webServer: undefined });
