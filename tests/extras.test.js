import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listMcps, deleteMcp } from '../src/configStore.js';
import { listSkills, deleteSkill, getAgentsDoc, saveAgentsDoc } from '../src/extras.js';
import { startServer } from '../src/server.js';

const MCP_CONFIG = `{
  // keep this comment
  "$schema": "https://opencode.ai/config.json",
  "providers": {},
  "mcp": {
    "servers": {
      "local-one": {
        "type": "local",
        "command": ["node", "server.js"],
        "environment": {
          "SECRET_TOKEN": "super-secret-value"
        }
      },
      "remote-one": {
        "type": "remote",
        "url": "https://mcp.example.test/mcp",
        "headers": {
          "Authorization": "Bearer hidden"
        },
        "disabled": true
      }
    }
  }
}
`;

function withTempHome(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-extras-test-'));
  const prevHome = process.env.OPENCODE_CHANGE_HOME;
  const prevConfig = process.env.OPENCODE_CHANGE_CONFIG;
  process.env.OPENCODE_CHANGE_HOME = dir;
  delete process.env.OPENCODE_CHANGE_CONFIG;
  const opencodeDir = path.join(dir, '.config', 'opencode');
  fs.mkdirSync(opencodeDir, { recursive: true });
  fs.writeFileSync(path.join(opencodeDir, 'opencode.json'), MCP_CONFIG, 'utf8');
  try {
    return fn(dir, opencodeDir);
  } finally {
    if (prevHome === undefined) delete process.env.OPENCODE_CHANGE_HOME;
    else process.env.OPENCODE_CHANGE_HOME = prevHome;
    if (prevConfig === undefined) delete process.env.OPENCODE_CHANGE_CONFIG;
    else process.env.OPENCODE_CHANGE_CONFIG = prevConfig;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('listMcps summarizes local/remote servers and never exposes env/header secrets', () => {
  withTempHome(() => {
    const info = listMcps();
    assert.equal(info.mcps.length, 2);
    const local = info.mcps.find((m) => m.id === 'local-one');
    assert.equal(local.type, 'local');
    assert.deepEqual(local.command, ['node', 'server.js']);
    assert.equal(local.envCount, 1);
    assert.equal(local.disabled, false);
    const remote = info.mcps.find((m) => m.id === 'remote-one');
    assert.equal(remote.type, 'remote');
    assert.equal(remote.url, 'https://mcp.example.test/mcp');
    assert.equal(remote.headerCount, 1);
    assert.equal(remote.disabled, true);
    const serialized = JSON.stringify(info);
    assert.equal(serialized.includes('super-secret-value'), false);
    assert.equal(serialized.includes('Bearer hidden'), false);
  });
});

test('deleteMcp removes only the matching server, preserves comments and writes a backup', () => {
  withTempHome((dir, opencodeDir) => {
    const result = deleteMcp('local-one');
    assert.ok(result.backup && fs.existsSync(result.backup));
    const text = fs.readFileSync(path.join(opencodeDir, 'opencode.json'), 'utf8');
    assert.match(text, /\/\/ keep this comment/);
    assert.equal(text.includes('"local-one"'), false);
    assert.match(text, /"remote-one"/);
    assert.equal(listMcps().mcps.length, 1);
    assert.throws(() => deleteMcp('missing'), /not found/);
    assert.equal(fs.readdirSync(opencodeDir).some((f) => f.includes('.tmp-')), false);
  });
});

test('AGENTS.md can be read, created and updated with a backup', () => {
  withTempHome((dir, opencodeDir) => {
    const initial = getAgentsDoc();
    assert.equal(initial.exists, false);
    assert.equal(initial.content, '');

    const created = saveAgentsDoc({ content: '# Global rules\n' });
    assert.equal(created.unchanged, false);
    assert.equal(created.backup, null);
    assert.equal(getAgentsDoc().content, '# Global rules\n');

    const updated = saveAgentsDoc({ content: '# Global rules v2\n' });
    assert.ok(updated.backup && fs.existsSync(updated.backup));
    assert.equal(fs.readFileSync(updated.backup, 'utf8'), '# Global rules\n');

    const unchanged = saveAgentsDoc({ content: '# Global rules v2\n' });
    assert.equal(unchanged.unchanged, true);
    assert.equal(unchanged.backup, null);

    assert.throws(() => saveAgentsDoc({ content: 42 }), /content must be a string/);
    assert.throws(() => saveAgentsDoc({}), /content must be a string/);
    assert.equal(fs.readdirSync(opencodeDir).some((f) => f.includes('.tmp-')), false);
  });
});

test('skills discovery covers global roots, skips hidden/node_modules and supports nested skills', () => {
  withTempHome((dir) => {
    const write = (rel, content) => {
      const full = path.join(dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
    };
    write('.agents/skills/ponytail/SKILL.md', '---\nname: Ponytail\ndescription: Lazy senior dev\n---\nbody\n');
    write('.agents/skills/ponytail/nested/SKILL.md', '---\nname: Nested\n---\n');
    write('.agents/skills/.hidden/SKILL.md', '---\nname: Hidden\n---\n');
    write('.agents/skills/node_modules/pkg/SKILL.md', '---\nname: Ignored\n---\n');
    write('.claude/skills/review.md', '---\nname: Review\ndescription: >\n  Multi line\n  description\n---\n');
    write('.config/opencode/skills/teams/release/SKILL.md', '---\nname: Release\n---\n');

    const { skills } = listSkills();
    assert.deepEqual(
      skills.map((s) => `${s.source}:${s.relPath}`).sort(),
      ['agents:ponytail', 'claude:review.md', 'opencode:teams/release']
    );
    const ponytail = skills.find((s) => s.source === 'agents' && s.relPath === 'ponytail');
    assert.equal(ponytail.name, 'Ponytail');
    assert.equal(ponytail.description, 'Lazy senior dev');
    const review = skills.find((s) => s.source === 'claude');
    assert.equal(review.name, 'Review');
    assert.equal(review.description, 'Multi line description');
    assert.equal(review.kind, 'file');
  });
});

test('deleteSkill moves the skill to a hidden backup and rejects bad paths', () => {
  withTempHome((dir) => {
    const skillFile = path.join(dir, '.agents', 'skills', 'ponytail', 'SKILL.md');
    fs.mkdirSync(path.dirname(skillFile), { recursive: true });
    fs.writeFileSync(skillFile, '---\nname: Ponytail\n---\n', 'utf8');
    const fileSkill = path.join(dir, '.claude', 'skills', 'review.md');
    fs.mkdirSync(path.dirname(fileSkill), { recursive: true });
    fs.writeFileSync(fileSkill, '# review\n', 'utf8');

    const result = deleteSkill('agents', 'ponytail');
    assert.equal(fs.existsSync(path.dirname(skillFile)), false);
    assert.equal(fs.readFileSync(path.join(result.backup, 'SKILL.md'), 'utf8').includes('Ponytail'), true);
    assert.ok(result.backup.includes(`${path.sep}.backups${path.sep}skills${path.sep}`));
    assert.equal(listSkills().skills.some((s) => s.relPath === 'ponytail'), false);

    const fileResult = deleteSkill('claude', 'review.md');
    assert.equal(fs.existsSync(fileSkill), false);
    assert.equal(fs.readFileSync(fileResult.backup, 'utf8'), '# review\n');

    assert.throws(() => deleteSkill('agents', '../claude/skills/review.md'), /Invalid skill path/);
    assert.throws(() => deleteSkill('nope', 'x'), /Unknown skill source/);
    assert.throws(() => deleteSkill('agents', 'missing'), /not found/);
  });
});

test('HTTP API exposes MCPs, skills and AGENTS.md', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-extras-api-'));
  const prevHome = process.env.OPENCODE_CHANGE_HOME;
  const prevConfig = process.env.OPENCODE_CHANGE_CONFIG;
  process.env.OPENCODE_CHANGE_HOME = dir;
  delete process.env.OPENCODE_CHANGE_CONFIG;
  const opencodeDir = path.join(dir, '.config', 'opencode');
  fs.mkdirSync(opencodeDir, { recursive: true });
  fs.writeFileSync(path.join(opencodeDir, 'opencode.json'), MCP_CONFIG, 'utf8');
  const skillFile = path.join(dir, '.agents', 'skills', 'demo', 'SKILL.md');
  fs.mkdirSync(path.dirname(skillFile), { recursive: true });
  fs.writeFileSync(skillFile, '---\nname: Demo\n---\n', 'utf8');
  fs.writeFileSync(path.join(opencodeDir, 'AGENTS.md'), '# Initial\n', 'utf8');

  const { server, port } = await startServer({ port: 0 });
  const base = `http://127.0.0.1:${port}`;
  try {
    const mcpRes = await fetch(`${base}/api/mcps`);
    assert.equal(mcpRes.status, 200);
    assert.equal((await mcpRes.json()).mcps.length, 2);

    const delMcp = await fetch(`${base}/api/mcps/local-one`, { method: 'DELETE' });
    assert.equal(delMcp.status, 200);
    assert.equal((await delMcp.json()).id, 'local-one');

    const skillsRes = await fetch(`${base}/api/skills`);
    assert.equal(skillsRes.status, 200);
    const skills = (await skillsRes.json()).skills;
    assert.equal(skills.length, 1);
    assert.equal(skills[0].source, 'agents');

    const delSkill = await fetch(`${base}/api/skills/agents/${encodeURIComponent('demo')}`, { method: 'DELETE' });
    assert.equal(delSkill.status, 200);
    assert.equal((await delSkill.json()).relPath, 'demo');

    const agentsRes = await fetch(`${base}/api/agents`);
    assert.equal(agentsRes.status, 200);
    assert.equal((await agentsRes.json()).content, '# Initial\n');

    const putRes = await fetch(`${base}/api/agents`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: '# Updated\n' }),
    });
    assert.equal(putRes.status, 200);
    const putBody = await putRes.json();
    assert.equal(putBody.unchanged, false);
    assert.ok(putBody.backup && fs.existsSync(putBody.backup));
    assert.equal(fs.readFileSync(path.join(opencodeDir, 'AGENTS.md'), 'utf8'), '# Updated\n');
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    if (prevHome === undefined) delete process.env.OPENCODE_CHANGE_HOME;
    else process.env.OPENCODE_CHANGE_HOME = prevHome;
    if (prevConfig === undefined) delete process.env.OPENCODE_CHANGE_CONFIG;
    else process.env.OPENCODE_CHANGE_CONFIG = prevConfig;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
