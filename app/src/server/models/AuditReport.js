const mongoose = require('mongoose');

const reportVersionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    submittedAt: { type: Date },
    status: {
      type: String,
      enum: ['DRAFT', 'SUBMITTED'],
      default: 'DRAFT',
    },
    remarks: { type: String, trim: true },
    reportData: { type: mongoose.Schema.Types.Mixed },
  },
  { _id: false }
);

const auditReportSchema = new mongoose.Schema(
  {
    audit: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Audit',
      required: [true, 'Audit reference is required'],
      index: true,
    },
    assignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Assignment',
    },
    versions: {
      type: [reportVersionSchema],
      default: [],
    },
    currentVersion: {
      type: Number,
      default: 1,
    },
    // DRAFT until the team lead submits; SUBMITTED is final and locked.
    currentStatus: {
      type: String,
      enum: ['DRAFT', 'SUBMITTED'],
      default: 'DRAFT',
      index: true,
    },
    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    submittedAt: {
      type: Date,
      index: true,
    },
    uploadedFile: {
      filename: String,
      originalName: String,
      mimeType: String,
      size: Number,
      uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      uploadedAt: Date,
    },
  },
  {
    timestamps: true,
  }
);

// Reuse the compiled model when Next.js reloads this module (dev), instead of redefining it.
module.exports = mongoose.models.AuditReport || mongoose.model('AuditReport', auditReportSchema);
