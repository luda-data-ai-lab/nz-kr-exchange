module.exports = {
  apps: [
    {
      name: "nz-kr-exchange",
      cwd: "/home/ubuntu/nz-kr-exchange",
      script: "npm",
      args: "run start",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "512M",
      env: { NODE_ENV: "production", MOCK_MODE: "false", PORT: "3000" },
    },
  ],
};
