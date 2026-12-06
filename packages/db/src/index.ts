import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();
export type { Prisma } from "@prisma/client";
export type {
  Regulation, RegNode, OrgUnit, OrgFunction, Process, Sop, Fact, Document,
  ScopeCheck, Run, NodeVerdict, ArticleReview, LlmCall,
} from "@prisma/client";
