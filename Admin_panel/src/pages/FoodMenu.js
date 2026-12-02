import React, { useEffect, useState } from 'react';
import { collection, addDoc, doc, onSnapshot, updateDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase/firebase";
import { Plus } from 'lucide-react';
import './FoodMenu.css';

// Same `menuItems` collection as Menu Management and the guest app's menu.
// "Out of Stock" items stay listed in the app but cannot be ordered.
const isAvailable = (item) => item.status !== 'Out of Stock';

// Older items may hold the price as text such as "Rs. 1,800"
const parsePrice = (value) => Number(String(value ?? '').replace(/[^0-9.]/g, '').replace(/^\.+|\.+$/g, '')) || 0;

const FoodMenu = () => {
  const [menuItems, setMenuItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showAddItem, setShowAddItem] = useState(false);
  const [newItem, setNewItem] = useState({ name: '', category: 'Main Course', price: '' });

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, 'menuItems'),
      (snapshot) => {
        setMenuItems(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      (err) => {
        console.error('Menu items listener error:', err);
        setError('Could not load the menu from the database.');
        setLoading(false);
      }
    );
    return unsubscribe;
  }, []);

  const handleAddItem = async () => {
    if (!newItem.name || !newItem.price) return;
    try {
      await addDoc(collection(db, 'menuItems'), {
        name: newItem.name.trim(),
        category: newItem.category,
        price: parseFloat(newItem.price),
        status: 'Available',
        createdAt: serverTimestamp(),
      });
      setNewItem({ name: '', category: 'Main Course', price: '' });
      setShowAddItem(false);
    } catch (err) {
      console.error('Error adding menu item:', err);
      setError('Could not save the new menu item.');
    }
  };

  const toggleAvailability = async (item) => {
    try {
      await updateDoc(doc(db, 'menuItems', item.id), {
        status: isAvailable(item) ? 'Out of Stock' : 'Available',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error('Error updating menu item:', err);
      setError('Could not update availability.');
    }
  };

  // Sections follow the categories that actually exist in the database
  const categories = Array.from(new Set(menuItems.map((item) => item.category || 'Uncategorised')));

  return (
    <div className="food-menu">
      <div className="menu-header">
        <h2>Food Menu</h2>
        <button className="add-item-btn" onClick={() => setShowAddItem(true)}><Plus size={16} aria-hidden="true" /> Add Menu Item</button>
      </div>

      {error && <p className="ui-alert ui-alert--danger">{error}</p>}

      {showAddItem && (
        <div className="modal">
          <div className="modal-content">
            <h3>Add New Menu Item</h3>
            <input type="text" placeholder="Item Name" value={newItem.name} onChange={(e) => setNewItem({...newItem, name: e.target.value})} />
            <select value={newItem.category} onChange={(e) => setNewItem({...newItem, category: e.target.value})}>
              <option value="Breakfast">Breakfast</option>
              <option value="Starter">Starter</option>
              <option value="Main Course">Main Course</option>
              <option value="Fast Food">Fast Food</option>
              <option value="Dessert">Dessert</option>
              <option value="Drinks">Drinks</option>
            </select>
            <input type="number" step="0.01" placeholder="Price" value={newItem.price} onChange={(e) => setNewItem({...newItem, price: e.target.value})} />
            <div className="modal-buttons">
              <button className="primary" onClick={handleAddItem}>Add Item</button>
              <button onClick={() => setShowAddItem(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <p className="ui-muted">Loading menu...</p>
      ) : menuItems.length === 0 ? (
        <p className="ui-muted">No menu items in the database yet. Add one above or in Menu Management.</p>
      ) : (
        <div className="menu-categories">
          {categories.map(category => (
            <div key={category} className="category-section">
              <h3>{category}</h3>
              <div className="menu-items">
                {menuItems.filter(item => (item.category || 'Uncategorised') === category).map(item => (
                  <div key={item.id} className="menu-item">
                    <div className="item-info">
                      <h4>{item.name}</h4>
                      <p className="item-price">Rs. {parsePrice(item.price).toLocaleString()}</p>
                    </div>
                    <div className="item-status">
                      <span className={`availability ${isAvailable(item) ? 'available' : 'unavailable'}`}>
                        {isAvailable(item) ? 'Available' : 'Unavailable'}
                      </span>
                      <button onClick={() => toggleAvailability(item)} className="toggle-btn">
                        Toggle
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default FoodMenu;
