import type { Config } from "jest";
import nextJest from "next/jest.js";

const createJestConfig = nextJest({ dir: "./" });

const config: Config = {
  testEnvironment: "jsdom",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
  },
  // Playwright runs these.
  testPathIgnorePatterns: ["<rootDir>/e2e/"],
  // The database tests start an in-process Postgres each. With one worker per
  // core, a 4 GB machine runs short of memory and tests fail at random.
  maxWorkers: 3,
};

export default createJestConfig(config);
