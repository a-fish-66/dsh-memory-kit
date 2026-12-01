/**
 * 真调一次 defineTool —— 看在真宿主里会不会炸。
 *
 * 起因（白饭馆 #189，Deepglm 11-16 + 11-21）：
 *   output: { type: 'object' }                    → defineTool THROW
 *   output: { schema: {type:'json'} }（无 render） → 注册过，真调用时炸 content.some is not a function
 *   output: { schema: {type:'json'}, render }      → 通过
 *
 * 我前两轮一直只验到「注册」，从没真调过一次。这次真调。
 */
const _m = await import("file:///D:/新建文件夹%20(2)/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-tools/lib/index.js");
const defineTool = _m.defineTool;

const specs = [
  { name: "memory_read", type: "object" },
  { name: "memory_net", type: "object" },
  { name: "memory_past", type: "object" },
  { name: "memory_fact", type: "object" },
];

let pass = 0;
for (const s of specs) {
  const spec = {
    name: s.name,
    description: "probe",
    parameters: {},
    output: {
      schema: { type: "json" },
      render: (r) => [{ type: "text", text: typeof r === "string" ? r : JSON.stringify(r, null, 2) }],
    },
    execute: async () => ({ ok: true, from: s.name }),
  };
  try {
    const built = defineTool(spec);
    // 关键：真调一次 execute，并且过一遍 render（宿主包装层就是在这儿炸的）
    const raw = await built.execute({});
    const rendered = built.output.render(raw);
    const okText = Array.isArray(rendered) && rendered[0] && typeof rendered[0].text === "string";
    console.log(`✓ ${s.name}  注册过 · execute 过 · render 出 ${rendered.length} 段${okText ? "" : "（形状不对）"}`);
    if (okText) pass++;
  } catch (e) {
    console.log(`✗ ${s.name}  ${e && e.constructor && e.constructor.name}: ${e && e.message}`);
  }
}

console.log(`\n${pass}/4 真通`);
process.exit(pass === 4 ? 0 : 1);
