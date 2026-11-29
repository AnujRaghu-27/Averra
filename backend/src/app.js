const cors = require('cors');
const express = require('express');
const helmet = require('helmet');
const { env } = require('./config/env');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const { authRouter } = require('./routes/authRoutes');
const { adminRouter } = require('./routes/adminRoutes');
const healthRoutes = require('./routes/healthRoutes');
const { studentRouter } = require('./routes/studentRoutes');
const { teacherRouter } = require('./routes/teacherRoutes');

function createApp({
  corsOrigin = env.corsOrigin,
  customAuthRouter = authRouter,
  customAdminRouter = adminRouter,
  customStudentRouter = studentRouter,
  customTeacherRouter = teacherRouter,
  configureRoutes = null,
} = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: corsOrigin,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );
  app.use('/api/admin/students/import', express.json({ limit: '4mb' }));
  app.use(express.json({ limit: '16kb' }));

  app.use('/api/health', healthRoutes);
  app.use('/api/auth', customAuthRouter);
  app.use('/api/admin', customAdminRouter);
  app.use('/api/student', customStudentRouter);
  app.use('/api/teacher', customTeacherRouter);

  if (typeof configureRoutes === 'function') {
    configureRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = {
  createApp,
};
