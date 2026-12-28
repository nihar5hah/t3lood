// The public list of ACP agents for the labs. Nothing in it can be installed: instances name a stand-in as their command.
const agent = (id, name) => ({ id, name, version: "1.2.3", description: `${name} for the lab`, distribution: { npx: { package: `${id}@1.2.3`, args: ["acp"] } } });
export default { hosts: ["cdn.agentclientprotocol.com"], handle: () => ({ body: { version: "1", agents: [agent("devin", "Devin"), agent("lab-agent", "Lab Agent")] } }) };
