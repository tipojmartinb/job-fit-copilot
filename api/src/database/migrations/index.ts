import { CreateJobsTable1797005115112 } from './1797005115112-create-jobs-table.js';
import { CreateCandidatesAndEvidence1797200000000 } from './1797200000000-create-candidates-and-evidence.js';
import { AddCandidateProfileAttributes1797300000000 } from './1797300000000-add-candidate-profile-attributes.js';
import { CreateMatchesTable1797400000000 } from './1797400000000-create-matches-table.js';

/**
 * Every migration, in order. The list is explicit (no globs) so it works the
 * same from the compiled build, from tests and from the TypeORM CLI. Add new
 * migrations here (ADR-018).
 */
export const migrations = [
  CreateJobsTable1797005115112,
  CreateCandidatesAndEvidence1797200000000,
  AddCandidateProfileAttributes1797300000000,
  CreateMatchesTable1797400000000,
];
