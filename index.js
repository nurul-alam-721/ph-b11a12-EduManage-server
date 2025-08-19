require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { MongoClient, ObjectId } = require("mongodb");
const admin = require("firebase-admin");
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const app = express();
app.use(cors());
app.use(express.json());

const decodedKey = Buffer.from(process.env.FB_SERVICE_KEY, "base64").toString(
  "utf8"
);
const serviceAccount = JSON.parse(decodedKey);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});
const uri =
  `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}` +
  `@cluster0.ljb3mts.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;
const client = new MongoClient(uri, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
});

let usersCollection;
let teacherRequestsCollection;
let classesCollection;
let enrollmentsCollection;
let paymentsCollection;
let assignmentsCollection;
let submissionsCollection;
let teachingEvaluationsCollection;
async function run() {
  try {
    // await client.connect();
    const db = client.db("EduManageDB");
    usersCollection = db.collection("users");
    teacherRequestsCollection = db.collection("teacherRequests");
    classesCollection = db.collection("classes");
    paymentsCollection = db.collection("payments");
    enrollmentsCollection = db.collection("enrollments");
    assignmentsCollection = db.collection("assignments");
    submissionsCollection = db.collection("submissions");
    teachingEvaluationsCollection = db.collection("teachingEvaluations");
    // Verify Firebase token middleware
    const verifyFBToken = async (req, res, next) => {
      const authHeader = req.headers?.authorization;
      if (!authHeader?.startsWith("Bearer ")) {
        return res.status(401).send({ error: "Unauthorized access" });
      }
      const token = authHeader.split(" ")[1];
      try {
        const decoded = await admin.auth().verifyIdToken(token);
        req.decoded = decoded;
        next();
      } catch (err) {
        return res.status(403).send({ error: "Forbidden: Invalid token" });
      }
    };
    // Verify Admin middleware
    const verifyAdmin = async (req, res, next) => {
      const email = req.decoded.email;
      const user = await usersCollection.findOne({ email });
      if (!user || user.role !== "admin") {
        return res.status(403).send({ message: "Unauthorized access" });
      }
      next();
    };
    // Verify Teacher middleware
    const verifyTeacher = async (req, res, next) => {
      const email = req.decoded.email;
      const user = await usersCollection.findOne({ email });
      if (!user || user.role !== "teacher") {
        return res.status(403).send({ message: "Unauthorized access" });
      }
      next();
    };
    // Verify Student middleware
    const verifyStudent = async (req, res, next) => {
      const email = req.decoded.email;
      const user = await usersCollection.findOne({ email });
      if (!user || user.role !== "student") {
        return res.status(403).send({ message: "Unauthorized access" });
      }
      next();
    };
    app.get("/", (req, res) => {
      res.send("EduManage Server is Running");
    });
    // Users APIs
    app.get("/users", verifyFBToken, verifyAdmin, async (req, res) => {
      try {
        const users = await usersCollection.find().toArray();
        res.send(users);
      } catch (error) {
        res.status(500).send({ message: "Failed to fetch users" });
      }
    });
    app.post("/users", async (req, res) => {
      const {
        name,
        email,
        photoURL,
        phone,
        joinDate,
        role = "student",
      } = req.body;
      try {
        const existingUser = await usersCollection.findOne({ email });
        if (existingUser) {
          return res.status(409).json({ message: "User already exists" });
        }
        const result = await usersCollection.insertOne({
          name,
          email,
          photoURL,
          role,
          phone,
          joinDate,
        });
        res.status(201).json(result);
      } catch (err) {
        res.status(500).json({ message: "Failed to create user" });
      }
    });
    app.get("/users/:email", async (req, res) => {
      try {
        const user = await usersCollection.findOne({ email: req.params.email });
        res.json(user);
      } catch {
        res.status(500).json({ message: "Failed to fetch user" });
      }
    });
    app.get("/users/role/:email", async (req, res) => {
      const user = await usersCollection.findOne({ email: req.params.email });
      res.send({ role: user?.role || null });
    });
    app.get("/me", verifyFBToken, async (req, res) => {
      try {
        const user = await usersCollection.findOne({
          email: req.decoded.email,
        });
        res.send(user || {});
      } catch {
        res.status(500).send({ message: "Failed to fetch current user" });
      }
    });

    // Teacher Requests APIs
    app.post("/teacher-requests", verifyFBToken, async (req, res) => {
      const request = req.body;
      request.status = "pending";
      request.email = req.decoded.email;
      try {
        const existing = await teacherRequestsCollection.findOne({
          email: request.email,
          status: { $in: ["pending", "rejected"] },
        });
        if (existing) {
          return res.status(409).send({
            message: "You already have a pending or rejected request",
          });
        }
        const result = await teacherRequestsCollection.insertOne(request);
        res.status(201).send({ insertedId: result.insertedId });
      } catch (err) {
        res.status(500).send({ message: "Failed to submit request" });
      }
    });
    app.get("/teacher-requests/:email", verifyFBToken, async (req, res) => {
      const email = req.params.email;
      try {
        const request = await teacherRequestsCollection.findOne({ email });
        res.send(request || {});
      } catch {
        res.status(500).send({ message: "Failed to get request" });
      }
    });
    app.get("/teacher-requests", verifyFBToken, async (req, res) => {
      try {
        const all = await teacherRequestsCollection.find().toArray();
        res.send(all);
      } catch {
        res.status(500).send({ message: "Failed to fetch requests" });
      }
    });
    app.patch(
      "/teacher-requests/approve/:id",
      verifyFBToken,
      verifyAdmin,
      async (req, res) => {
        const id = req.params.id;
        try {
          const result = await teacherRequestsCollection.updateOne(
            { _id: new ObjectId(id) },
            { $set: { status: "approved" } }
          );
          res.send(result);
        } catch {
          res.status(500).send({ message: "Failed to approve request" });
        }
      }
    );
    app.patch(
      "/teacher-requests/reject/:id",
      verifyFBToken,
      verifyAdmin,
      async (req, res) => {
        const id = req.params.id;
        try {
          const result = await teacherRequestsCollection.updateOne(
            { _id: new ObjectId(id) },
            { $set: { status: "rejected" } }
          );
          res.send(result);
        } catch {
          res.status(500).send({ message: "Failed to reject request" });
        }
      }
    );
    app.patch(
      "/users/promote-to-teacher/:email",
      verifyFBToken,
      verifyAdmin,
      async (req, res) => {
        const email = req.params.email;
        try {
          const result = await usersCollection.updateOne(
            { email },
            { $set: { role: "teacher" } }
          );
          res.send(result);
        } catch {
          res.status(500).send({ message: "Failed to promote user" });
        }
      }
    );

    // Add this endpoint to make a user an admin
    app.patch(
      "/users/make-admin/:id",
      verifyFBToken,
      verifyAdmin,
      async (req, res) => {
        const id = req.params.id;
        try {
          const result = await usersCollection.updateOne(
            { _id: new ObjectId(id) },
            { $set: { role: "admin" } }
          );
          if (result.matchedCount === 0) {
            return res.status(404).send({ message: "User not found" });
          }
          res.send(result);
        } catch (error) {
          res.status(500).send({ message: "Failed to make user admin" });
        }
      }
    );

    app.patch(
      "/users/make-admin/:id",
      verifyFBToken,
      verifyAdmin,
      async (req, res) => {
        const id = req.params.id;
        try {
          const result = await usersCollection.updateOne(
            { _id: new ObjectId(id) },
            { $set: { role: "admin" } }
          );
          if (result.matchedCount === 0) {
            return res.status(404).send({ message: "User not found" });
          }
          res.send(result);
        } catch (error) {
          res.status(500).send({ message: "Failed to make user admin" });
        }
      }
    );

    app.patch(
      "/users/remove-admin/:id",
      verifyFBToken,
      verifyAdmin,
      async (req, res) => {
        const id = req.params.id;
        try {
          const result = await usersCollection.updateOne(
            { _id: new ObjectId(id) },
            { $set: { role: "student" } }
          );
          if (result.matchedCount === 0) {
            return res.status(404).send({ message: "User not found" });
          }
          res.send(result);
        } catch (error) {
          res.status(500).send({ message: "Failed to remove admin role" });
        }
      }
    );
    // Dashboard summary
    app.get("/dashboard-summary", async (req, res) => {
      try {
        const totalUsers = await usersCollection.countDocuments();
        const totalClasses = await classesCollection.countDocuments();
        const totalEnrollments = await enrollmentsCollection.countDocuments();
        res.json({ totalUsers, totalClasses, totalEnrollments });
      } catch (error) {
        res.status(500).json({ message: "Failed to fetch dashboard summary" });
      }
    });
    // Classes APIs
    // GET all classes (admin, no filter)
    app.get("/classes", verifyFBToken, verifyAdmin, async (req, res) => {
      try {
        const allClasses = await classesCollection.find().toArray();
        res.send(allClasses);
      } catch (error) {
        res.status(500).send({ message: "Failed to fetch classes" });
      }
    });
    // GET all approved classes (for general display) - MODIFIED
    app.get("/classes/approved", async (req, res) => {
      try {
        const approvedClasses = await classesCollection
          .find({ status: "approved" })
          .toArray();

        // Transform the data to ensure all required fields are present
        const transformedClasses = await Promise.all(
          approvedClasses.map(async (classItem) => {
            // Get instructor name if missing
            let instructorName = classItem.instructorName;
            if (!instructorName && classItem.email) {
              const instructor = await usersCollection.findOne({
                email: classItem.email,
              });
              instructorName = instructor
                ? instructor.name
                : "Expert Instructor";
            }

            // Set default image if missing
            const image =
              classItem.image ||
              "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?ixlib=rb-4.0.3&auto=format&fit=crop&w=600&q=80";

            // Ensure totalEnrolled exists and is a number
            const totalEnrolled = classItem.totalEnrolled || 0;

            // Return the transformed class object
            return {
              ...classItem,
              instructorName,
              image,
              totalEnrolled,
              // Add alias for compatibility with frontend
              totalEnrolled: totalEnrolled,
            };
          })
        );

        res.send(transformedClasses);
      } catch (error) {
        res.status(500).send({ message: "Failed to fetch approved classes" });
      }
    });
    app.get("/classes/approved/:id", verifyFBToken, async (req, res) => {
      try {
        const id = req.params.id;
        let query;

        if (ObjectId.isValid(id)) {
          query = { _id: new ObjectId(id), status: "approved" };
        } else {
          query = { _id: id, status: "approved" };
        }

        const classItem = await classesCollection.findOne(query);

        if (!classItem) {
          return res.status(404).send({
            message: "Class not found or not approved",
          });
        }

        // If the class is found and approved, send it to any authenticated user
        res.send(classItem);
      } catch (error) {
        res.status(500).send({
          message: "Failed to fetch approved class",
          error: error.message,
        });
      }
    });
    // GET teacher's classes
    app.get(
      "/classes/teacher/:email",
      verifyFBToken,
      verifyTeacher,
      async (req, res) => {
        try {
          const teacherClasses = await classesCollection
            .find({ email: req.params.email })
            .toArray();
          res.send(teacherClasses);
        } catch (err) {
          res.status(500).send({ message: "Failed to fetch teacher classes" });
        }
      }
    );
    // POST new class (teacher) - MODIFIED
    app.post("/classes", verifyFBToken, verifyTeacher, async (req, res) => {
      try {
        const newClass = req.body;
        newClass.status = "pending";
        newClass.totalEnrolled = 0;
        newClass.createdAt = new Date();

        // Add instructor name if not provided
        if (!newClass.instructorName) {
          const user = await usersCollection.findOne({
            email: req.decoded.email,
          });
          newClass.instructorName = user ? user.name : "Expert Instructor";
        }

        const result = await classesCollection.insertOne(newClass);
        res.send(result);
      } catch (err) {
        res.status(500).send({ message: "Failed to add class" });
      }
    });
    app.get("/classes/:id", async (req, res) => {
      const id = req.params.id;
      try {
        const classData = await classesCollection.findOne({
          _id: new ObjectId(id),
        });
        if (!classData) {
          return res.status(404).json({ message: "Class not found" });
        }
        res.send(classData);
      } catch (error) {
        res.status(500).json({
          message: "Failed to fetch class",
          error: error.message,
        });
      }
    });
    // PATCH update class (teacher)
    app.patch(
      "/classes/:id",
      verifyFBToken,
      verifyTeacher,
      async (req, res) => {
        try {
          const id = req.params.id;
          const updateDoc = { $set: req.body };
          const result = await classesCollection.updateOne(
            { _id: new ObjectId(id) },
            updateDoc
          );
          res.send(result);
        } catch (err) {
          res.status(500).send({ message: "Failed to update class" });
        }
      }
    );
    // DELETE class (teacher)
    app.delete(
      "/classes/:id",
      verifyFBToken,
      verifyTeacher,
      async (req, res) => {
        try {
          const id = req.params.id;
          const result = await classesCollection.deleteOne({
            _id: new ObjectId(id),
          });
          res.send(result);
        } catch (err) {
          res.status(500).send({ message: "Failed to delete class" });
        }
      }
    );
    // PATCH approve class (admin)
    app.patch(
      "/classes/approve/:id",
      verifyFBToken,
      verifyAdmin,
      async (req, res) => {
        try {
          const result = await classesCollection.updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { status: "approved" } }
          );
          res.send(result);
        } catch {
          res.status(500).send({ message: "Failed to approve class" });
        }
      }
    );
    // PATCH reject class (admin)
    app.patch(
      "/classes/reject/:id",
      verifyFBToken,
      verifyAdmin,
      async (req, res) => {
        try {
          const result = await classesCollection.updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { status: "rejected" } }
          );
          res.send(result);
        } catch {
          res.status(500).send({ message: "Failed to reject class" });
        }
      }
    );
    // STRIPE PAYMENTS
    // POST: Create Stripe payment intent
    app.post(
      "/create-payment-intent",
      verifyFBToken,
      verifyStudent,
      async (req, res) => {
        try {
          const { amount, currency = "usd", metadata = {} } = req.body;
          // Stripe expects amount in cents. Assuming 'amount' from frontend is in dollars.
          // Ensure the amount is a number and convert to integer cents.
          const amountInCents = parseInt(parseFloat(amount) * 100);
          if (isNaN(amountInCents) || amountInCents <= 0) {
            return res.status(400).send({ error: "Invalid amount provided." });
          }
          const paymentIntent = await stripe.paymentIntents.create({
            amount: amountInCents,
            currency,
            automatic_payment_methods: { enabled: true },
            metadata, // metadata will include classId, title, userEmail
          });
          res.send({ clientSecret: paymentIntent.client_secret });
        } catch (err) {
          res
            .status(500)
            .send({ error: err.message || "Failed to create payment intent" });
        }
      }
    );
    // POST: Save payment info and create enrollment (consolidated API) - MODIFIED
    app.post("/payments", verifyFBToken, verifyStudent, async (req, res) => {
      try {
        const payment = req.body;
        const {
          classId,
          transactionId,
          email,
          amount,
          title,
          className,
          classImage,
          teacherName,
          studentEmail,
        } = payment;
        if (!classId || !transactionId || !email || !amount || !title) {
          return res
            .status(400)
            .send({ error: "Missing required payment details." });
        }
        // Ensure classId is a valid ObjectId before proceeding
        if (!ObjectId.isValid(classId)) {
          return res.status(400).send({ error: "Invalid Class ID format." });
        }
        // Check if student is already enrolled in this class to prevent duplicate enrollments via backend
        const existingEnrollment = await enrollmentsCollection.findOne({
          classId: new ObjectId(classId),
          studentEmail: studentEmail, // Use studentEmail from payment data
        });
        if (existingEnrollment) {
          return res
            .status(409)
            .send({ message: "You are already enrolled in this class." });
        }
        // Save to payment history (you can add more fields if needed)
        const paymentRecord = {
          ...payment, // Includes all data sent from frontend (classId, transactionId, etc.)
          createdAt: new Date(),
        };
        const paymentResult = await paymentsCollection.insertOne(paymentRecord);
        // Create the enrollment record (this replaces the separate /enrollments endpoint for payment-driven enrollments)
        const enrollmentRecord = {
          classId: new ObjectId(classId),
          studentEmail: studentEmail,
          price: amount,
          transactionId: transactionId,
          enrollmentDate: new Date(),
          className: className || title,
          classImage: classImage,
          teacherName: teacherName,
        };
        const enrollmentResult = await enrollmentsCollection.insertOne(
          enrollmentRecord
        );
        // Increment totalEnrolled for the class (FIXED FIELD NAME)
        const updateResult = await classesCollection.updateOne(
          { _id: new ObjectId(classId) },
          {
            $inc: { totalEnrolled: 1 },
          }
        );
        res.send({
          insertedId: paymentResult.insertedId,
          enrollmentId: enrollmentResult.insertedId,
          modifiedCount: updateResult.modifiedCount,
          message: "Payment and enrollment successful!",
        });
      } catch (err) {
        res.status(500).send({
          error: err.message || "Failed to process payment and enrollment.",
        });
      }
    });
    // Add this endpoint to your server code
    app.get(
      "/payments/student",
      verifyFBToken,
      verifyStudent,
      async (req, res) => {
        try {
          const studentEmail = req.decoded.email;

          // Get all payments for the student
          const payments = await paymentsCollection
            .find({ studentEmail: studentEmail })
            .sort({ createdAt: -1 }) // Most recent first
            .toArray();

          // Add payment method default (Stripe) for all payments
          const paymentsWithMethod = payments.map((payment) => ({
            ...payment,
            paymentMethod: "Stripe", // Default payment method
          }));

          res.send(paymentsWithMethod);
        } catch (error) {
          res.status(500).send({ message: "Failed to fetch payments" });
        }
      }
    );

    app.get("/payments/:id", verifyFBToken, verifyStudent, async (req, res) => {
      try {
        const paymentId = req.params.id;
        const payment = await paymentsCollection.findOne({
          _id: new ObjectId(paymentId),
          studentEmail: req.decoded.email,
        });

        if (!payment) {
          return res.status(404).send({ message: "Payment not found" });
        }

        res.send({ ...payment, paymentMethod: "Stripe" });
      } catch (error) {
        res.status(500).send({ message: "Failed to fetch payment details" });
      }
    });

    app.get("/enrollments/:email", verifyFBToken, async (req, res) => {
      try {
        const studentEmail = req.params.email;
        const user = await usersCollection.findOne({
          email: req.decoded.email,
        });

        // Admins can see ALL enrollments
        if (user.role === "admin") {
          const allEnrollments = await enrollmentsCollection.find().toArray();
          return res.send(allEnrollments);
        }

        // Teachers can see enrollments for THEIR classes only
        if (user.role === "teacher") {
          const teacherClasses = await classesCollection
            .find({
              email: req.decoded.email,
            })
            .toArray();

          const classIds = teacherClasses.map((c) => c._id);
          const enrollments = await enrollmentsCollection
            .find({
              classId: { $in: classIds },
            })
            .toArray();

          return res.send(enrollments);
        }

        // Students can ONLY see their own enrollments
        if (req.decoded.email !== studentEmail) {
          return res.status(403).send({
            message: "Forbidden: You can only view your own enrollments",
          });
        }

        // Fetch and return the student's enrollments
        const userEnrollments = await enrollmentsCollection
          .find({ studentEmail: studentEmail })
          .toArray();
        res.send(userEnrollments);
      } catch (error) {
        res.status(500).send({ message: "Failed to fetch enrollments" });
      }
    });
    // Get enrollments for a specific class
    app.get("/enrollments/class/:classId", async (req, res) => {
      const classId = req.params.classId;
      try {
        const enrollments = await enrollmentsCollection
          .find({ classId: new ObjectId(classId) })
          .toArray();
        res.send(enrollments);
      } catch (error) {
        res.status(500).json({
          message: "Failed to fetch enrollments",
          error: error.message,
        });
      }
    });
    // Assignments APIs
    app.get("/assignments/class/:classId", async (req, res) => {
      const classId = req.params.classId;
      try {
        const assignments = await assignmentsCollection
          .find({ classId })
          .toArray();
        res.send(assignments);
      } catch (error) {
        res.status(500).json({
          message: "Failed to fetch assignments",
          error: error.message,
        });
      }
    });
    app.post("/assignments", verifyFBToken, verifyTeacher, async (req, res) => {
      try {
        const assignment = req.body;
        const result = await assignmentsCollection.insertOne({
          ...assignment,
          createdAt: new Date(),
        });
        res.send(result);
      } catch (error) {
        res.status(500).json({
          message: "Failed to create assignment",
          error: error.message,
        });
      }
    });
    app.patch("/assignments/:id/increment", async (req, res) => {
      const id = req.params.id;
      try {
        const result = await assignmentsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $inc: { submissionCount: 1 } }
        );
        res.send(result);
      } catch (error) {
        res.status(500).json({
          message: "Failed to update submission count",
          error: error.message,
        });
      }
    });
    // Delete an assignment
    app.delete(
      "/assignments/:id",
      verifyFBToken,
      verifyTeacher,
      async (req, res) => {
        const id = req.params.id;
        try {
          // Check if the assignment exists
          const assignment = await assignmentsCollection.findOne({
            _id: new ObjectId(id),
          });
          if (!assignment) {
            return res.status(404).json({ message: "Assignment not found" });
          }

          // Delete the assignment
          const result = await assignmentsCollection.deleteOne({
            _id: new ObjectId(id),
          });

          if (result.deletedCount === 0) {
            return res
              .status(404)
              .json({ message: "Failed to delete assignment" });
          }

          res.status(200).json({
            message: "Assignment deleted successfully",
            deletedCount: result.deletedCount,
          });
        } catch (error) {
          console.error("Error deleting assignment:", error);
          res.status(500).json({
            message: "Failed to delete assignment",
            error: error.message,
          });
        }
      }
    );
    // Submissions APIs
    app.post("/submissions", async (req, res) => {
      try {
        const submission = req.body;
        const result = await submissionsCollection.insertOne(submission);
        res.send(result);
      } catch (error) {
        res.status(500).json({
          message: "Failed to create submission",
          error: error.message,
        });
      }
    });
    // Get submissions for a specific class
    app.get("/submissions/class/:classId", async (req, res) => {
      const classId = req.params.classId;
      try {
        const submissions = await submissionsCollection
          .find({ classId: classId })
          .toArray();
        res.send(submissions);
      } catch (error) {
        res.status(500).json({
          message: "Failed to fetch submissions",
          error: error.message,
        });
      }
    });
    // Teaching Evaluation APIs
    app.post("/teaching-evaluations", async (req, res) => {
      try {
        const feedback = req.body;
        const result = await teachingEvaluationsCollection.insertOne(feedback);
        res.send(result);
      } catch (error) {
        res.status(500).json({
          message: "Failed to submit teaching evaluation",
          error: error.message,
        });
      }
    });
    app.get("/teaching-evaluation", async (req, res) => {
      try {
        const result = await teachingEvaluationsCollection
          .find()
          .sort({ createdAt: -1 })
          .toArray();
        res.send(result);
      } catch (error) {
        res.status(500).json({
          message: "Failed to fetch teaching evaluations",
          error: error.message,
        });
      }
    });

    // Get teaching evaluations for a specific class
    app.get("/teaching-evaluations/class/:classId", async (req, res) => {
      const classId = req.params.classId;
      try {
        const evaluations = await teachingEvaluationsCollection
          .find({ classId: classId })
          .sort({ createdAt: -1 })
          .toArray();
        res.send(evaluations);
      } catch (error) {
        res.status(500).json({
          message: "Failed to fetch teaching evaluations",
          error: error.message,
        });
      }
    });

    app.delete("/teaching-evaluations/:id", verifyFBToken, async (req, res) => {
      const id = req.params.id;
      const userEmail = req.decoded.email; // Get email from Firebase token

      try {
        // Check if the evaluation exists and belongs to the current user
        const evaluation = await teachingEvaluationsCollection.findOne({
          _id: new ObjectId(id),
          studentEmail: userEmail, // Only allow deletion of own evaluations
        });

        if (!evaluation) {
          return res.status(404).json({
            message:
              "Teaching evaluation not found or you don't have permission to delete it",
          });
        }

        // Delete the evaluation
        const result = await teachingEvaluationsCollection.deleteOne({
          _id: new ObjectId(id),
        });

        res.status(200).json({
          message: "Teaching evaluation deleted successfully",
          deletedCount: result.deletedCount,
        });
      } catch (error) {
        console.error("Error deleting teaching evaluation:", error);
        res.status(500).json({
          message: "Failed to delete teaching evaluation",
          error: error.message,
        });
      }
    });
    const port = process.env.PORT || 3000;
    app.listen(port, () => console.log(`Server running on port ${port}`));
  } catch (err) {
    console.error("Server startup error:", err);
  }
}
run().catch(console.error);
