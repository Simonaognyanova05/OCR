const express = require("express");
const cors = require("cors");
const { config } = require("./config/env");
const healthRoutes = require("./routes/healthRoutes");
const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const companyRoutes = require("./routes/companyRoutes");
const contractRoutes = require("./routes/contractRoutes");
const documentRoutes = require("./routes/documentRoutes");
const publicDemoRoutes = require("./routes/publicDemoRoutes");
const expenseControlRoutes = require("./routes/expenseControlRoutes");
const { errorMiddleware } = require("./middleware/errorMiddleware");
const { securityHeadersMiddleware } = require("./middleware/securityHeadersMiddleware");

const app = express();

if (config.nodeEnv === "production") {
  app.set("trust proxy", 1);
}

app.use(securityHeadersMiddleware);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigins.length === 0 || config.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error("CORS origin is not allowed"));
    },
  })
);
app.use(express.json({ limit: "1mb" }));

app.use(healthRoutes);
app.use("/api", publicDemoRoutes);
app.use("/api", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api", companyRoutes);
app.use("/api", contractRoutes);
app.use("/api/expense-control", expenseControlRoutes);
app.use("/api", documentRoutes);

app.use(errorMiddleware);

module.exports = app;
