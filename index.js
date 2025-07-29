require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { MongoClient, ObjectId } = require("mongodb");
const admin = require("firebase-admin");
const serviceAccount = require("./edumanage-firebase-admin-key.json");

const app = express();
app.use(cors());
app.use(express.json());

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

async function run() {
  try {
    await client.connect();
    const db = client.db("EduManageDB");
    usersCollection = db.collection("users");
    teacherRequestsCollection = db.collection("teacherRequests");
    classesCollection = db.collection("classes");
    enrollmentsCollection = db.collection("enrollments");
    console.log("🗄️ Connected to MongoDB collections");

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
      const { name, email, photoURL, role = "student" } = req.body;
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

    app.get("/teacher-requests/:email", verifyAdmin, verifyFBToken, async (req, res) => {
      const email = req.params.email;
      try {
        const request = await teacherRequestsCollection.findOne({ email });
        res.send(request || {});
      } catch {
        res.status(500).send({ message: "Failed to get request" });
      }
    });

    app.get("/teacher-requests", verifyFBToken, verifyAdmin, async (req, res) => {
      try {
        const all = await teacherRequestsCollection.find().toArray();
        res.send(all);
      } catch {
        res.status(500).send({ message: "Failed to fetch requests" });
      }
    });

    app.patch("/teacher-requests/approve/:id", verifyFBToken, verifyAdmin, async (req, res) => {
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
    });

    app.patch("/teacher-requests/reject/:id", verifyFBToken, verifyAdmin, async (req, res) => {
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
    });

    app.patch("/users/promote-to-teacher/:email", verifyFBToken, verifyAdmin, async (req, res) => {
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
    });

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

    // GET teacher's classes
    app.get("/classes/teacher/:email", verifyFBToken, verifyTeacher, async (req, res) => {
      try {
        const teacherClasses = await classesCollection
          .find({ email: req.params.email })
          .toArray();
        res.send(teacherClasses);
      } catch (err) {
        res.status(500).send({ message: "Failed to fetch teacher classes" });
      }
    });

    // POST new class (teacher)
    app.post("/classes", verifyFBToken, verifyTeacher, async (req, res) => {
      try {
        const newClass = req.body;
        newClass.status = "pending";
        newClass.totalEnrolled = 0;
        newClass.createdAt = new Date();
        const result = await classesCollection.insertOne(newClass);
        res.send(result);
      } catch (err) {
        res.status(500).send({ message: "Failed to add class" });
      }
    });

    // PATCH update class (teacher)
    app.patch("/classes/:id", verifyFBToken, verifyTeacher, async (req, res) => {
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
    });

    // DELETE class (teacher)
    app.delete("/classes/:id", verifyFBToken, verifyTeacher, async (req, res) => {
      try {
        const id = req.params.id;
        const result = await classesCollection.deleteOne({ _id: new ObjectId(id) });
        res.send(result);
      } catch (err) {
        res.status(500).send({ message: "Failed to delete class" });
      }
    });

    // PATCH approve class (admin)
    app.patch("/classes/approve/:id", verifyFBToken, verifyAdmin, async (req, res) => {
      try {
        const result = await classesCollection.updateOne(
          { _id: new ObjectId(req.params.id) },
          { $set: { status: "approved" } }
        );
        res.send(result);
      } catch {
        res.status(500).send({ message: "Failed to approve class" });
      }
    });

    // PATCH reject class (admin)
    app.patch("/classes/reject/:id", verifyFBToken, verifyAdmin, async (req, res) => {
      try {
        const result = await classesCollection.updateOne(
          { _id: new ObjectId(req.params.id) },
          { $set: { status: "rejected" } }
        );
        res.send(result);
      } catch {
        res.status(500).send({ message: "Failed to reject class" });
      }
    });

    const port = process.env.PORT || 3000;
    app.listen(port, () => console.log(`Server running on port ${port}`));
  } catch (err) {
    console.error("Server startup error:", err);
  }
}

run().catch(console.error);
