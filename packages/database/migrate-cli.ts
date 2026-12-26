import {required} from "../config/index.ts";
import {migrateDatabase} from "./migrate.ts";

await migrateDatabase(required(process.env, "DATABASE_URL"));
