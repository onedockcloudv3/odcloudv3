CREATE TABLE central_business_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES central_business_workspaces(id) ON DELETE CASCADE,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 180), status text NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','doing','done')),
 assignee_id uuid REFERENCES users(id) ON DELETE SET NULL, created_by uuid REFERENCES users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX central_business_tasks_workspace_idx ON central_business_tasks(workspace_id,created_at DESC);
CREATE TABLE central_business_activity (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), group_id uuid NOT NULL REFERENCES central_subscription_groups(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL, action text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX central_business_activity_group_idx ON central_business_activity(group_id,created_at DESC);
